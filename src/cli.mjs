import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { collectLocalEnv } from "./local-env.mjs";
import { fetchEgressInfo } from "./egress.mjs";
import { analyzeEnvironmentConsistency, analyzeHeaders } from "./analyzer.mjs";
import { auditCdpEndpoint, DEFAULT_CDP_PORTS, scanCdpPorts } from "./cdp.mjs";
import { renderHtmlReport, startAuditServer } from "./server.mjs";
import { startMcpServer } from "./mcp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf-8"));

const HELP_TEXT = `browser-env-check v${pkg.version} — 6-dimension browser environment & CDP auditor

Usage:
  browser-env-check                         Check local timezone/locale vs. egress IP
  browser-env-check serve [options]         Start zero-intrusion local audit site (real HTTP + JS + Worker + WebRTC + CDP probe)
  browser-env-check scan [--ports 9222,...] Scan localhost CDP browser debug ports
  browser-env-check cdp <port|url>          Run 6-dimension audit on a live browser via CDP WebSocket
  browser-env-check headers [options]       Check User-Agent / Client Hints / Locale alignment
  browser-env-check mcp                     Start zero-dependency stdio MCP server (6 tools)

Options:
  --json                 Output structured JSON
  --html <path>          Write offline flat HTML report to file
  --min-score <n>        CI gate: exit with code 2 if score < n
  --offline              Skip remote egress IP lookup
  --share                Mask egress IP in output
  --endpoint <url>       Custom IP/timezone JSON endpoint
  --port <n>             Port for 'serve' mode (default: auto)
  --once                 Stop 'serve' automatically after first report
  --open                 Open default browser for 'serve' mode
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

function bar(score, width = 12) {
  const filled = Math.round((Math.max(0, Math.min(100, score)) / 100) * width);
  return `${"=".repeat(filled)}${".".repeat(width - filled)}`;
}

function renderReport(title, report) {
  const lines = [];
  const liePart = typeof report.lieCount === "number" ? `, lieCount: ${report.lieCount}` : "";
  lines.push(`${title}  (Grade: ${report.grade}, Score: ${report.score}/100${liePart})`);
  lines.push("-".repeat(72));

  if (Array.isArray(report.dimensions)) {
    for (const d of report.dimensions) {
      lines.push(`[${d.grade}] ${d.label.padEnd(28)} ${bar(d.score)} ${String(d.score).padStart(3)}/100`);
      for (const c of d.checks) {
        if (c.status === "fail" || c.status === "warn") {
          lines.push(`    ${statusTag(c.status)} ${c.label}: ${c.detail}`);
        }
      }
    }
  } else {
    for (const c of report.checks) {
      lines.push(`${statusTag(c.status)} ${c.label}: ${c.detail}`);
    }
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

function openBrowser(url) {
  const platform = process.platform;
  const cmd = platform === "win32" ? "cmd" : platform === "darwin" ? "open" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
  } catch {
    // Non-fatal
  }
}

function maybeWriteHtml(flags, title, report) {
  if (!flags.html) return;
  fs.writeFileSync(flags.html, renderHtmlReport(title, report), "utf-8");
  if (!flags.json) {
    console.error(`Saved HTML report: ${path.resolve(flags.html)}`);
  }
}

function applyMinScoreGate(flags, report) {
  if (flags.minScore === null || Number.isNaN(flags.minScore)) return 0;
  if (typeof report.score === "number" && report.score < flags.minScore) {
    if (!flags.json) {
      console.error(`Gate failed: score ${report.score} < --min-score ${flags.minScore}`);
    }
    return 2;
  }
  return 0;
}

function parseFlags(argv) {
  const positional = [];
  const flags = {
    json: false,
    offline: false,
    share: false,
    help: false,
    version: false,
    once: false,
    open: false,
    port: 0,
    minScore: null,
    html: "",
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
    else if (a === "--once") flags.once = true;
    else if (a === "--open") flags.open = true;
    else if (a === "-h" || a === "--help") flags.help = true;
    else if (a === "-v" || a === "--version") flags.version = true;
    else if (a === "--port" && argv[i + 1]) flags.port = Number(argv[++i]) || 0;
    else if (a === "--min-score" && argv[i + 1]) flags.minScore = Number(argv[++i]);
    else if (a === "--html" && argv[i + 1]) flags.html = argv[++i];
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

  if (cmd === "serve") {
    const srv = await startAuditServer({
      port: flags.port,
      offline: flags.offline,
      share: flags.share,
      endpoint: flags.endpoint,
      once: flags.once,
      onReport: flags.once
        ? null
        : (report) => {
            maybeWriteHtml(flags, "browser-env-check Live Audit", report);
            if (flags.json) console.log(JSON.stringify(report, null, 2));
            else console.log(`\n${renderReport("Live Browser Audit", report)}\n`);
          },
    });
    console.error(`Listening at ${srv.url}`);
    if (flags.open) openBrowser(srv.url);

    if (flags.once) {
      const report = await srv.waitForFirstReport();
      maybeWriteHtml(flags, "browser-env-check Live Audit", report);
      if (flags.json) console.log(JSON.stringify(report, null, 2));
      else console.log(renderReport("Live Browser Audit", report));
      await srv.close();
      return applyMinScoreGate(flags, report);
    }

    await new Promise(() => {});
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
    maybeWriteHtml(flags, `CDP Browser Audit (${report.endpoint})`, report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport(`CDP Browser Audit (${report.endpoint})`, report));
    return applyMinScoreGate(flags, report);
  }

  if (cmd === "headers") {
    const report = analyzeHeaders({
      userAgent: flags.ua,
      acceptLanguage: flags.lang,
      secChUaPlatform: flags.platform,
      timeZone: flags.tz,
      countryCode: flags.country,
    });
    maybeWriteHtml(flags, "Browser Header Consistency", report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport("Browser Header Consistency", report));
    return applyMinScoreGate(flags, report);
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
    maybeWriteHtml(flags, "browser-env-check", report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport("browser-env-check", report));
    return applyMinScoreGate(flags, report);
  }

  console.error(`Unknown command: ${cmd}\nRun 'browser-env-check --help' for usage.`);
  return 1;
}
