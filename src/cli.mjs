import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { collectLocalEnv } from "./local-env.mjs";
import { fetchEgressInfo } from "./egress.mjs";
import {
  analyzeEnvironmentConsistency,
  analyzeHeaders,
  auditBrowserSnapshot,
  compareProfiles,
} from "./analyzer.mjs";
import { auditCdpEndpoint, DEFAULT_CDP_PORTS, scanCdpPorts } from "./cdp.mjs";
import { startAuditServer } from "./server.mjs";
import { formatDiffTerminal, writeReportFile } from "./report.mjs";
import { startMcpServer } from "./mcp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf-8"));

const HELP_TEXT = `browser-env-check v${pkg.version} — 6-dimension browser environment & CDP auditor

Usage:
  browser-env-check                         Check local timezone/locale vs. egress IP
  browser-env-check serve [options]         Start zero-intrusion local audit site (real HTTP + JS + Worker + SharedWorker + WebRTC + CDP)
  browser-env-check scan [--ports 9222,...] Scan localhost CDP browser debug ports
  browser-env-check cdp <port|url>          Run 6-dimension audit on a live browser via CDP WebSocket
  browser-env-check headers [options]       Check User-Agent / Client Hints / Locale alignment
  browser-env-check snapshot <file.json>    Audit a saved browser snapshot JSON offline
  browser-env-check diff <a.json> <b.json>  Compare two browser snapshots & compute similarity
  browser-env-check mcp                     Start zero-dependency stdio MCP server (7 tools)

Options:
  --json                 Output structured JSON
  --pdf [path]           Write zero-dependency vector PDF 1.4 report (default: browser-env-check-report.pdf)
  --html [path]          Write offline flat HTML report (default: browser-env-check-report.html)
  --report <path>        Write report by extension (.pdf or .html)
  --min-score <n>        CI gate: exit with code 2 if score < n
  --offline              Skip remote egress IP lookup
  --share                Mask egress & WebRTC IPs in output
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

async function maybeWriteReports(flags, title, report) {
  const targets = [];
  if (flags.html) targets.push(flags.html);
  if (flags.pdf) targets.push(flags.pdf);
  if (flags.report) targets.push(flags.report);

  for (const target of [...new Set(targets)]) {
    const written = await writeReportFile(target, title, report);
    if (!flags.json) {
      console.error(`Saved ${written.format.toUpperCase()} report: ${path.resolve(target)} (${written.bytes} bytes)`);
    }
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

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf-8"));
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
    pdf: "",
    report: "",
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
    else if (a === "--html") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-") && /\.html?$/i.test(next)) {
        flags.html = argv[++i];
      } else {
        flags.html = "browser-env-check-report.html";
      }
    } else if (a === "--pdf") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-") && /\.pdf$/i.test(next)) {
        flags.pdf = argv[++i];
      } else {
        flags.pdf = "browser-env-check-report.pdf";
      }
    } else if (a === "--report" && argv[i + 1]) flags.report = argv[++i];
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
  if (argv.length === 0 && (process.env.GLAMA_VERSION || process.env.MCP_SERVER === "1")) {
    startMcpServer();
    return 0;
  }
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
        : async (report) => {
            await maybeWriteReports(flags, "browser-env-check Live Audit", report);
            if (flags.json) console.log(JSON.stringify(report, null, 2));
            else console.log(`\n${renderReport("Live Browser Audit", report)}\n`);
          },
    });
    console.error(`Listening at ${srv.url}`);
    if (flags.open) openBrowser(srv.url);

    if (flags.once) {
      const report = await srv.waitForFirstReport();
      await maybeWriteReports(flags, "browser-env-check Live Audit", report);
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
    await maybeWriteReports(flags, `CDP Browser Audit (${report.endpoint})`, report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport(`CDP Browser Audit (${report.endpoint})`, report));
    return applyMinScoreGate(flags, report);
  }

  if (cmd === "snapshot") {
    const filePath = positional[1];
    if (!filePath) {
      console.error("Usage: browser-env-check snapshot <file.json>");
      return 1;
    }
    const raw = readJsonFile(filePath);
    const payload = raw && typeof raw.snapshot === "object" ? raw : { snapshot: raw };
    const report = auditBrowserSnapshot({
      snapshot: payload.snapshot || {},
      httpHeaders: payload.httpHeaders || null,
      egress: payload.egress || null,
      share: flags.share,
      mode: "browser",
    });
    await maybeWriteReports(flags, `Snapshot Audit (${path.basename(filePath)})`, report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport(`Snapshot Audit (${path.basename(filePath)})`, report));
    return applyMinScoreGate(flags, report);
  }

  if (cmd === "diff") {
    const fileA = positional[1];
    const fileB = positional[2];
    if (!fileA || !fileB) {
      console.error("Usage: browser-env-check diff <profileA.json> <profileB.json>");
      return 1;
    }
    const rawA = readJsonFile(fileA);
    const rawB = readJsonFile(fileB);
    const snapA = rawA && typeof rawA.snapshot === "object" ? rawA.snapshot : rawA;
    const snapB = rawB && typeof rawB.snapshot === "object" ? rawB.snapshot : rawB;
    const diffReport = compareProfiles(snapA, snapB);
    const title = `Profile Diff (${path.basename(fileA)} vs ${path.basename(fileB)})`;
    await maybeWriteReports(flags, title, diffReport);
    if (flags.json) console.log(JSON.stringify(diffReport, null, 2));
    else console.log(formatDiffTerminal(title, diffReport));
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
    await maybeWriteReports(flags, "Browser Header Consistency", report);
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
    await maybeWriteReports(flags, "browser-env-check", report);
    if (flags.json) console.log(JSON.stringify(report, null, 2));
    else console.log(renderReport("browser-env-check", report));
    return applyMinScoreGate(flags, report);
  }

  console.error(`Unknown command: ${cmd}\nRun 'browser-env-check --help' for usage.`);
  return 1;
}
