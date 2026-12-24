import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  analyzeCdpAudit,
  analyzeEnvironmentConsistency,
  analyzeHeaders,
  collectLocalEnv,
  fetchEgressInfo,
  handleMcpRequest,
  maskIp,
  redactProxyUrl,
  scanCdpPorts,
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

describe("local-env helpers", () => {
  it("masks IPv4 and IPv6 addresses and redacts proxy credentials", () => {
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

describe("analyzers", () => {
  it("scores aligned environment as S", () => {
    const report = analyzeEnvironmentConsistency({
      localEnv: {
        timeZone: "America/New_York",
        primaryLocale: "en-US",
        hasProxyEnv: false,
        proxyEnv: {},
      },
      egress: {
        ip: "203.0.113.10",
        countryCode: "US",
        city: "New York",
        timeZone: "America/New_York",
      },
      share: true,
    });
    assert.equal(report.grade, "S");
    assert.equal(report.score, 100);
    assert.equal(report.egress.ip, "203.0.*.*");
  });

  it("flags timezone and locale mismatches", () => {
    const report = analyzeEnvironmentConsistency({
      localEnv: {
        timeZone: "Asia/Tokyo",
        primaryLocale: "ja-JP",
        hasProxyEnv: false,
        proxyEnv: {},
      },
      egress: {
        ip: "203.0.113.10",
        countryCode: "US",
        city: "Los Angeles",
        timeZone: "America/Los_Angeles",
      },
    });
    assert.ok(report.score < 50);
    assert.equal(report.grade, "D");
    assert.ok(report.issues.length >= 2);
  });

  it("detects CDP webdriver flag, UA vs Client Hints conflict, and software WebGL", () => {
    const report = analyzeCdpAudit({
      snapshot: {
        webdriver: true,
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
        userAgentDataPlatform: "macOS",
        outerWidth: 0,
        outerHeight: 0,
        innerWidth: 1280,
        innerHeight: 720,
        timeZone: "America/New_York",
        languages: ["en-US"],
        webglRenderer: "Google SwiftShader",
      },
      egress: {
        ip: "203.0.113.10",
        countryCode: "US",
        timeZone: "America/New_York",
      },
    });
    assert.ok(report.issues.some((i) => i.includes("webdriver")));
    assert.ok(report.issues.some((i) => i.includes("Client Hints")));
    assert.ok(report.issues.some((i) => i.includes("SwiftShader")));
  });

  it("validates HTTP headers consistency", () => {
    const ok = analyzeHeaders({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
      secChUaPlatform: "Windows",
      acceptLanguage: "en-US,en;q=0.9",
      timeZone: "America/New_York",
      countryCode: "US",
    });
    assert.equal(ok.grade, "S");

    const bad = analyzeHeaders({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0",
      secChUaPlatform: "Windows",
      acceptLanguage: "ja-JP",
      timeZone: "Asia/Tokyo",
      countryCode: "US",
    });
    assert.equal(bad.grade, "D");
    assert.equal(bad.issues.length, 3);
  });
});

describe("loopback HTTP endpoints & CDP scan", () => {
  it("fetches normalized egress metadata from custom loopback endpoint", async () => {
    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ip: "203.0.113.88",
          country_code: "US",
          country_name: "United States",
          city: "Seattle",
          timezone: { id: "America/Los_Angeles" },
          connection: { asn: 7922, isp: "Example ISP" },
        })
      );
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      const info = await fetchEgressInfo({ endpoint: `http://127.0.0.1:${port}/ip` });
      assert.equal(info.ip, "203.0.113.88");
      assert.equal(info.countryCode, "US");
      assert.equal(info.timeZone, "America/Los_Angeles");
      assert.equal(info.asn, "7922");
    } finally {
      server.close();
    }
  });

  it("scans a mock localhost CDP port", async () => {
    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/json/version") {
        res.end(
          JSON.stringify({
            Browser: "Chrome/131.0.0.0",
            "Protocol-Version": "1.3",
            webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/browser/mock",
          })
        );
        return;
      }
      if (req.url === "/json/list") {
        res.end(JSON.stringify([{ id: "p1", type: "page", title: "Test", url: "about:blank" }]));
        return;
      }
      res.statusCode = 404;
      res.end("{}");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      const found = await scanCdpPorts([port]);
      assert.equal(found.length, 1);
      assert.equal(found[0].browser, "Chrome/131.0.0.0");
      assert.equal(found[0].pages.length, 1);
    } finally {
      server.close();
    }
  });
});

describe("MCP server & registry alignment", () => {
  it("keeps server.json aligned with package.json constraints", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8"));
    const srv = JSON.parse(fs.readFileSync(path.join(rootDir, "server.json"), "utf-8"));
    assert.equal(srv.name, pkg.mcpName);
    assert.equal(srv.version, pkg.version);
    assert.ok(srv.description.length <= 100);
    assert.equal(srv.packages[0].identifier, pkg.name);
  });

  it("handles initialize, ping, tools/list, and check_browser_headers tool call", async () => {
    const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    assert.equal(init.result.serverInfo.name, "io.github.anbobrowser/browser-env-check");

    const ping = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "ping" });
    assert.deepEqual(ping.result, {});

    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    assert.equal(list.result.tools.length, 4);

    const call = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "check_browser_headers",
        arguments: {
          userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
          secChUaPlatform: "Windows",
          acceptLanguage: "en-US,en;q=0.9",
          timeZone: "America/New_York",
          countryCode: "US",
        },
      },
    });
    const parsed = JSON.parse(call.result.content[0].text);
    assert.equal(parsed.grade, "S");
  });

  it("runs CLI --version, --help, --offline --json, and headers --json cleanly", async () => {
    const ver = await runCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), "0.1.0");

    const help = await runCli(["--help"]);
    assert.equal(help.code, 0);
    assert.ok(help.stdout.includes("browser-env-check"));

    const off = await runCli(["--offline", "--json"]);
    assert.equal(off.code, 0);
    const offJson = JSON.parse(off.stdout);
    assert.equal(offJson.grade, "N/A");

    const hdr = await runCli([
      "headers",
      "--ua", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
      "--platform", "Windows",
      "--lang", "en-US",
      "--tz", "America/New_York",
      "--country", "US",
      "--json",
    ]);
    assert.equal(hdr.code, 0);
    assert.equal(JSON.parse(hdr.stdout).grade, "S");
  });
});
