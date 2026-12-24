import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectLocalEnv } from "./local-env.mjs";
import { fetchEgressInfo } from "./egress.mjs";
import { analyzeEnvironmentConsistency, analyzeHeaders } from "./analyzer.mjs";
import { auditCdpEndpoint, DEFAULT_CDP_PORTS, scanCdpPorts } from "./cdp.mjs";
import { startMcpServer } from "./mcp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf-8"));

const HELP_TEXT = `browser-env-check v${pkg.version} — Audit browser environment consistency & CDP sessions

Usage:
  browser-env-check                         Check local timezone/locale vs. egress IP
  browser-env-check --offline               Inspect local environment only (no network)
  browser-env-check --share                 Mask IP address for safe screenshot sharing
  browser-env-check scan [--ports 9222,...] Scan localhost CDP browser debug ports
  browser-env-check cdp <port|url>          Audit live browser flags via CDP WebSocket
  browser-env-check headers [options]       Check User-Agent / Client Hints / Locale alignment
  browser-env-check mcp                     Start zero-dependency stdio MCP server

Options:
  --json                 Output structured JSON
  --offline              Skip remote egress IP lookup
  --share                Mask egress IP in output
  --endpoint <url>       Custom IP/timezone JSON endpoint
  --ports <list>         Comma-separated CDP ports to scan
  --ua <string>          User-Agent header (for 'headers' command)
  --lang <string>        Accept-Language header (for 'headers' command)
  --platform <string>    Sec-CH-UA-Platform header (for 'headers' command)
  --tz <string>          IANA timezone (for 'headers' command)
  --country <code2>      ISO alpha-2 country code (for 'headers' command)
  -v, --version          Print version
  -h, --help             Show this help message

Website: https://www.anbobrowser.com/
`;

function statusTag(status) {
  switch (status) {
    case "pass": return "[PASS]";
    case "warn": return "[WARN]";
    case "fail": return "[FAIL]";
    case "info": return "[INFO]";
    default: return "[SKIP]";
  }
}

function renderReport(title, report) {
  const lines = [];
  lines.push(`${title}  (Grade: ${report.grade}, Score: ${report.score}/100)`);
  lines.push("-".repeat(64));
  for (const c of report.checks) {
    lines.push(`${statusTag(c.status)} ${c.label}: ${c.detail}`);
  }
  if (report.recommendations?.length) {
    lines.push("");
    lines.push("Recommendations:");
    for (const r of report.recommendations) {
      lines.push(`  - ${r}`);
    }
  }
  return lines.join("\n");
}

function parseFlags(argv) {
  const positional = [];
  const flags = {
    json: false,
    offline: false,
    share: false,
    help: false,
    version: false,
    endpoint: "",
    ports: "",
    ua: "",
    lang: "",
    platform: "",
    tz: "",
    country: "",
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") flags.json = true;
    else if (a === "--offline") flags.offline = true;
    else if (a === "--share") flags.share = true;
    else if (a === "-h" || a === "--help") flags.help = true;
    else if (a === "-v" || a === "--version") flags.version = true;
    else if (a === "--endpoint" && argv[i + 1]) flags.endpoint = argv[++i];
    else if (a === "--ports" && argv[i + 1]) flags.ports = argv[++i];
    else if (a === "--ua" && argv[i + 1]) flags.ua = argv[++i];
    else if (a === "--lang" && argv[i + 1]) flags.lang = argv[++i];
    else if (a === "--platform" && argv[i + 1]) flags.platform = argv[++i];
    else if (a === "--tz" && argv[i + 1]) flags.tz = argv[++i];
    else if (a === "--country" && argv[i + 1]) flags.country = argv[++i];
    else if (!a.startsWith("-")) positional.push(a);
  }
  return { positional, flags };
}

export async function main(argv = process.argv.slice(2)) {
  const { positional, flags } = parseFlags(argv);

  if (flags.version) {
    console.log(pkg.version);
    return 0;
  }
  if (flags.help) {
    console.log(HELP_TEXT.trimEnd());
    return 0;
  }

  const cmd = (positional[0] || "me").toLowerCase();

  if (cmd === "mcp") {
    startMcpServer();
    return 0;
  }

  if (cmd === "scan") {
    const ports = flags.ports
      ? flags.ports.split(",").map((s) => Number(s.trim())).filter(Boolean)
      : DEFAULT_CDP_PORTS;
    const instances = await scanCdpPorts(ports);
    if (flags.json) {
      console.log(JSON.stringify({ ports, instances }, null, 2));
    } else if (!instances.length) {
      console.log(`No running CDP browser instances found on ports: ${ports.join(", ")}`);
    } else {
      console.log(`Found ${instances.length} CDP browser instance(s):`);
      for (const inst of instances) {
        console.log(`  - ${inst.baseUrl}  (${inst.browser})  pages=${inst.pages.length}`);
      }
    }
    return 0;
  }

  if (cmd === "cdp") {
    const target = positional[1];
    if (!target) {
      console.error("Usage: browser-env-check cdp <port|http://127.0.0.1:9222>");
      return 1;
    }
    const egress = flags.offline ? null : await fetchEgressInfo({ endpoint: flags.endpoint }).catch(() => null);
    const report = await auditCdpEndpoint(target, { egress, share: flags.share });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(renderReport(`CDP Browser Audit (${report.endpoint})`, report));
    }
    return 0;
  }

  if (cmd === "headers") {
    const report = analyzeHeaders({
      userAgent: flags.ua,
      acceptLanguage: flags.lang,
      secChUaPlatform: flags.platform,
      timeZone: flags.tz,
      countryCode: flags.country,
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(renderReport("Browser Header Consistency", report));
    }
    return 0;
  }

  if (cmd === "me" || cmd === "check") {
    const localEnv = collectLocalEnv();
    let egress = null;
    if (!flags.offline) {
      try {
        egress = await fetchEgressInfo({ endpoint: flags.endpoint });
      } catch (err) {
        if (!flags.json) {
          console.error(`Warning: Could not reach egress IP endpoint (${err.message}); showing local environment only.`);
        }
      }
    }
    const report = analyzeEnvironmentConsistency({ localEnv, egress, share: flags.share });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(renderReport("browser-env-check", report));
    }
    return 0;
  }

  console.error(`Unknown command: ${cmd}\nRun 'browser-env-check --help' for usage.`);
  return 1;
}
