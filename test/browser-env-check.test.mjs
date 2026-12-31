import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  analyzeCdpAudit,
  analyzeEnvironmentConsistency,
  analyzeHeaders,
  auditBrowserSnapshot,
  collectLocalEnv,
  compareProfiles,
  fetchEgressInfo,
  generatePdfReport,
  handleMcpRequest,
  maskIp,
  redactProxyUrl,
  renderDiffHtmlReport,
  renderHtmlReport,
  scanCdpPorts,
  startAuditServer,
  writeReportFile,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const binPath = path.join(rootDir, "bin", "browser-env-check.mjs");

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [binPath, ...args], {
      cwd: rootDir,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function makeCleanSnapshot(overrides = {}) {
  return {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
    userAgentDataPlatform: "Windows",
    userAgentDataHighEntropy: { platform: "Windows", architecture: "x86", bitness: "64" },
    platform: "Win32",
    language: "en-US",
    languages: ["en-US", "en"],
    timeZone: "America/New_York",
    dateTzOffsetMin: -300,
    expectedTzOffsetMin: -300,
    webdriver: false,
    hardwareConcurrency: 8,
    deviceMemory: 8,
    innerWidth: 1280,
    innerHeight: 720,
    outerWidth: 1280,
    outerHeight: 800,
    webglRenderer: "ANGLE (NVIDIA RTX 3060 Direct3D11)",
    canvasHash: "a1b2c3d4",
    canvasNoiseDetected: false,
    toStringTampered: false,
    lies: [],
    automationGlobals: [],
    cdpRuntimeEnableDetected: false,
    worker: {
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
      userAgentDataPlatform: "Windows",
      platform: "Win32",
      language: "en-US",
      languages: ["en-US", "en"],
      timeZone: "America/New_York",
      hardwareConcurrency: 8,
      deviceMemory: 8,
    },
    webrtcSupported: true,
    webrtcCandidates: [{ type: "host", address: "abc123.local", protocol: "udp" }],
    ...overrides,
  };
}

describe("local-env helpers", () => {
  it("masks IPv4/IPv6 and redacts proxy credentials", () => {
    assert.equal(maskIp("203.0.113.42"), "203.0.*.*");
    assert.equal(maskIp("2001:db8:abcd::1"), "2001:db8:*:*");
    assert.equal(
      redactProxyUrl("socks5://alice:s3cr3t@198.51.100.5:1080"),
      "socks5://alice:***@198.51.100.5:1080"
    );
  });

  it("collects local env and redacts proxy variables", () => {
    const env = collectLocalEnv({
      HTTP_PROXY: "http://bob:pass123@198.51.100.9:7890",
      LANG: "en_US.UTF-8",
    });
    assert.equal(env.hasProxyEnv, true);
    assert.equal(env.proxyEnv.HTTP_PROXY, "http://bob:***@198.51.100.9:7890");
    assert.equal(env.primaryLocale, "en-US");
  });
});

describe("6-dimension auditBrowserSnapshot", () => {
  it("scores a clean aligned browser snapshot as S (100/100, lieCount=0)", () => {
    const report = auditBrowserSnapshot({
      snapshot: makeCleanSnapshot(),
      httpHeaders: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
        "sec-ch-ua-platform": '"Windows"',
        "accept-language": "en-US,en;q=0.9",
      },
      egress: { ip: "203.0.113.10", countryCode: "US", timeZone: "America/New_York" },
      share: true,
    });
    assert.equal(report.grade, "S");
    assert.equal(report.score, 100);
    assert.equal(report.lieCount, 0);
    assert.equal(report.dimensions.length, 6);
    assert.equal(report.egress.ip, "203.0.*.*");
  });

  it("detects worker vs window mismatch, high-entropy conflict, lies, Runtime.enable & WebRTC leaks", () => {
    const report = auditBrowserSnapshot({
      snapshot: makeCleanSnapshot({
        dateTzOffsetMin: 480,
        expectedTzOffsetMin: -300,
        webdriver: true,
        canvasNoiseDetected: true,
        toStringTampered: true,
        cdpRuntimeEnableDetected: true,
        automationGlobals: ["__playwright__binding__"],
        webglRenderer: "Apple M2",
        userAgentDataHighEntropy: { platform: "macOS", architecture: "x86", bitness: "64" },
        worker: {
          userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0.0.0",
          platform: "MacIntel",
          language: "en-US",
          languages: ["en-US"],
          timeZone: "Asia/Tokyo",
          hardwareConcurrency: 4,
          deviceMemory: 8,
          userAgentDataPlatform: "macOS",
        },
        webrtcCandidates: [
          { type: "host", address: "192.168.1.42", protocol: "udp" },
          { type: "srflx", address: "198.51.100.77", protocol: "udp" },
        ],
      }),
      httpHeaders: {
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0",
        "sec-ch-ua-platform": '"Linux"',
        "accept-language": "ja-JP",
      },
      egress: { ip: "203.0.113.10", countryCode: "US", timeZone: "America/New_York" },
      share: true,
    });
    assert.equal(report.grade, "D");
    assert.ok(report.lieCount >= 3);
    assert.ok(report.issues.some((i) => i.includes("Worker mismatch")));
    assert.ok(report.issues.some((i) => i.includes("architecture (x86)")));
    assert.ok(report.issues.some((i) => i.includes("Runtime.enable")));
    assert.ok(report.issues.some((i) => i.includes("srflx")));
    assert.ok(report.issues.some((i) => i.includes("LAN IPv4")));
    // Verify --share masks WebRTC raw IPs
    assert.ok(report.snapshot.webrtcCandidates.every((c) => c.address.includes("*")));
  });

  it("skips CDP Runtime.enable probe in active cdp mode to prevent false positives", () => {
    const report = analyzeCdpAudit({
      snapshot: makeCleanSnapshot({ cdpRuntimeEnableDetected: true }),
      egress: { ip: "203.0.113.10", countryCode: "US", timeZone: "America/New_York" },
    });
    const probeCheck = report.checks.find((c) => c.id === "cdp_runtime_enable");
    assert.equal(probeCheck.status, "skip");
    assert.equal(report.grade, "S");
  });

  it("compares two browser profile snapshots accurately", () => {
    const a = makeCleanSnapshot();
    const b = makeCleanSnapshot({ canvasHash: "deadbeef", hardwareConcurrency: 16 });
    const diff = compareProfiles(a, b);
    assert.equal(diff.identical, false);
    assert.equal(diff.diffCount, 2);
    assert.ok(diff.differences.some((d) => d.field === "canvasHash"));
  });

  it("preserves backward compatibility for analyzeEnvironmentConsistency and analyzeHeaders", () => {
    const envReport = analyzeEnvironmentConsistency({
      localEnv: { timeZone: "Asia/Tokyo", primaryLocale: "ja-JP", hasProxyEnv: false, proxyEnv: {} },
      egress: { ip: "203.0.113.10", countryCode: "US", city: "LA", timeZone: "America/Los_Angeles" },
    });
    assert.equal(envReport.grade, "D");

    const hdrOk = analyzeHeaders({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
      secChUaPlatform: "Windows",
      acceptLanguage: "en-US,en;q=0.9",
      timeZone: "America/New_York",
      countryCode: "US",
    });
    assert.equal(hdrOk.grade, "S");
  });
});

describe("serve mode, HTML report & loopback endpoints", () => {
  it("serves live audit page with Accept-CH headers and scores POST /api/report", async () => {
    const srv = await startAuditServer({ offline: true, once: false });
    try {
      const pageResp = await fetch(srv.url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
          "Sec-CH-UA-Platform": '"Windows"',
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      assert.equal(pageResp.status, 200);
      assert.ok(pageResp.headers.get("accept-ch")?.includes("Sec-CH-UA-Platform"));
      const html = await pageResp.text();
      const sidMatch = html.match(/\/api\/report\?sid=([a-f0-9]+)/);
      assert.ok(sidMatch, "Expected session sid in serve HTML");

      const reportResp = await fetch(`${srv.url}api/report?sid=${sidMatch[1]}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: makeCleanSnapshot() }),
      });
      assert.equal(reportResp.status, 200);
      const report = await reportResp.json();
      assert.equal(report.grade, "S");
      assert.equal(report.dimensions.length, 6);

      const offlineHtml = renderHtmlReport("Test Report", report);
      assert.ok(offlineHtml.includes("Test Report"));
      assert.ok(offlineHtml.includes("Worker vs Window Parity"));
    } finally {
      await srv.close();
    }
  });

  it("fetches normalized egress metadata & scans mock CDP port", async () => {
    const ipSrv = http.createServer((_, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ip: "203.0.113.88",
          country_code: "US",
          timezone: { id: "America/Los_Angeles" },
          connection: { asn: 7922, isp: "Example ISP" },
        })
      );
    });
    const cdpSrv = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/json/version") {
        res.end(JSON.stringify({ Browser: "Chrome/131.0.0.0", webSocketDebuggerUrl: "ws://127.0.0.1:1/x" }));
      } else {
        res.end(JSON.stringify([{ id: "1", type: "page", title: "T", url: "about:blank" }]));
      }
    });
    await new Promise((r) => ipSrv.listen(0, "127.0.0.1", r));
    await new Promise((r) => cdpSrv.listen(0, "127.0.0.1", r));
    try {
      const info = await fetchEgressInfo({ endpoint: `http://127.0.0.1:${ipSrv.address().port}/ip` });
      assert.equal(info.asn, "7922");
      const found = await scanCdpPorts([cdpSrv.address().port]);
      assert.equal(found.length, 1);
    } finally {
      ipSrv.close();
      cdpSrv.close();
    }
  });
});

describe("MCP server (7 tools) & CLI gates", () => {
  it("keeps server.json aligned with package.json v0.3.0 constraints", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8"));
    const srv = JSON.parse(fs.readFileSync(path.join(rootDir, "server.json"), "utf-8"));
    assert.equal(srv.name, pkg.mcpName);
    assert.equal(srv.version, pkg.version);
    assert.equal(pkg.version, "0.3.0");
    assert.ok(srv.description.length <= 100);
    assert.equal(srv.packages[0].identifier, pkg.name);
  });

  it("exposes all 7 read-only MCP tools and executes audit, compare & probe script", async () => {
    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.equal(list.result.tools.length, 7);
    for (const t of list.result.tools) {
      assert.equal(t.annotations?.readOnlyHint, true);
      assert.equal(t.annotations?.destructiveHint, false);
    }

    const auditCall = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "audit_fingerprint_payload", arguments: { snapshot: makeCleanSnapshot() } },
    });
    assert.equal(JSON.parse(auditCall.result.content[0].text).grade, "S");

    const cmpCall = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "compare_profiles",
        arguments: { profileA: makeCleanSnapshot(), profileB: makeCleanSnapshot({ timeZone: "Asia/Tokyo" }) },
      },
    });
    const cmpJson = JSON.parse(cmpCall.result.content[0].text);
    assert.equal(cmpJson.identical, false);
    assert.ok(typeof cmpJson.similarityPct === "number");

    const scriptCall = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_browser_probe_script", arguments: { enableCdpProbe: true } },
    });
    const scriptJson = JSON.parse(scriptCall.result.content[0].text);
    assert.equal(scriptJson.version, "0.3.0");
    assert.ok(scriptJson.expression.includes("SharedWorker"));
  });

  it("supports v0.3.0 SharedWorker parity, GPU/OS sanity, TTS voice check, and screen geometry", () => {
    const report = auditBrowserSnapshot({
      snapshot: makeCleanSnapshot({
        language: "ja-JP",
        languages: ["ja-JP"],
        speechVoiceLangs: ["en-US", "de-DE"],
        platform: "MacIntel",
        webglRenderer: "ANGLE (Apple M3 Metal)",
        screenWidth: 1280,
        screenHeight: 720,
        availWidth: 1280,
        availHeight: 900,
        sharedWorker: {
          userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
          platform: "Win32",
          language: "en-US",
          languages: ["en-US"],
          timeZone: "Europe/Berlin",
          hardwareConcurrency: 8,
          deviceMemory: 8,
          userAgentDataPlatform: "Windows",
        },
      }),
      egress: { ip: "203.0.113.10", countryCode: "JP", timeZone: "Asia/Tokyo" },
    });
    assert.ok(report.issues.some((i) => i.includes("speechSynthesis voices")));
    assert.ok(report.issues.some((i) => i.includes("navigator.platform")));
    assert.ok(report.issues.some((i) => i.includes("Apple Silicon/GPU")));
    assert.ok(report.issues.some((i) => i.includes("SharedWorker mismatch")));
    assert.ok(report.issues.some((i) => i.includes("Screen/viewport geometry")));

    const pdfBuf = generatePdfReport("v0.3.0 Audit Test", report);
    const pdfStr = pdfBuf.toString("latin1");
    assert.ok(pdfStr.startsWith("%PDF-1.4"));
    assert.ok(pdfStr.includes("%%EOF"));

    const diff = compareProfiles(makeCleanSnapshot(), makeCleanSnapshot({ webglRenderer: "ANGLE (Apple M3)", colorDepth: 30 }));
    const diffPdf = generatePdfReport("Diff Test", diff).toString("latin1");
    assert.ok(diffPdf.startsWith("%PDF-1.4"));
    assert.ok(diffPdf.includes("%%EOF"));
    assert.ok(renderDiffHtmlReport("Diff Test", diff).includes("webglRenderer"));
  });

  it("supports CLI --version, --pdf, snapshot, diff, --min-score exit code 2, and mcp handshake", async () => {
    const ver = await runCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), "0.3.0");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bec-v03-"));
    try {
      const snapA = path.join(tmpDir, "a.json");
      const snapB = path.join(tmpDir, "b.json");
      const pdfOut = path.join(tmpDir, "audit.pdf");
      const diffHtml = path.join(tmpDir, "diff.html");
      fs.writeFileSync(snapA, JSON.stringify({ snapshot: makeCleanSnapshot() }));
      fs.writeFileSync(snapB, JSON.stringify({ snapshot: makeCleanSnapshot({ timeZone: "Europe/London" }) }));

      const snapRun = await runCli(["snapshot", snapA, "--pdf", pdfOut, "--min-score", "95"]);
      assert.equal(snapRun.code, 0);
      assert.equal(fs.readFileSync(pdfOut).subarray(0, 8).toString("latin1"), "%PDF-1.4");

      const diffRun = await runCli(["diff", snapA, snapB, "--html", diffHtml]);
      assert.equal(diffRun.code, 0);
      assert.ok(fs.readFileSync(diffHtml, "utf-8").includes("timeZone"));

      const tmpHtml = path.join(tmpDir, "headers.html");
      const failGate = await runCli([
        "headers",
        "--ua", "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0.0.0",
        "--platform", "Windows",
        "--lang", "ja-JP",
        "--tz", "Asia/Tokyo",
        "--country", "US",
        "--min-score", "90",
        "--html", tmpHtml,
      ]);
      assert.equal(failGate.code, 2);
      assert.ok(fs.existsSync(tmpHtml));

      const wRes = await writeReportFile(path.join(tmpDir, "w.pdf"), "Write Test", compareProfiles(makeCleanSnapshot(), makeCleanSnapshot()));
      assert.equal(wRes.format, "pdf");

      const mcpChild = await new Promise((resolve) => {
        const c = spawn(process.execPath, [binPath, "mcp"], { cwd: rootDir, stdio: ["pipe", "pipe", "pipe"] });
        let out = "";
        c.stdout.on("data", (d) => (out += d.toString()));
        c.on("close", (code) => resolve({ code, out }));
        c.stdin.end('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
      });
      assert.equal(mcpChild.code, 0);
      assert.equal(JSON.parse(mcpChild.out.trim()).result.serverInfo.version, "0.3.0");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
