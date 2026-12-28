<div align="center">

# browser-env-check

**Zero-dependency 6-dimension browser environment &amp; CDP auditor — catch timezone/locale mismatches, HTTP vs. JS Client Hints conflicts, Web Worker parity drift, API tampering (`lieCount`), CDP `Runtime.enable` leaks, and WebRTC exposure from your terminal or AI agent.**

<p>
  <img src="https://img.shields.io/badge/node-%3E%3D20-0958D9?style=flat-square&labelColor=0F172A" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-0958D9?style=flat-square&labelColor=0F172A" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/version-0.2.0-0958D9?style=flat-square&labelColor=0F172A" alt="v0.2.0" />
  <img src="https://img.shields.io/badge/license-MIT-0958D9?style=flat-square&labelColor=0F172A" alt="MIT License" />
  <a href="https://www.anbobrowser.com/"><img src="https://img.shields.io/badge/website-anbobrowser.com-0958D9?style=flat-square&labelColor=0F172A" alt="AnBoBrowser" /></a>
  <a href="https://glama.ai/mcp/servers/anbobrowser/browser-env-check"><img src="https://glama.ai/mcp/servers/anbobrowser/browser-env-check/badges/score.svg" alt="Glama MCP Server" /></a>
</p>

<p>
  <strong>English</strong> ·
  <a href="https://github.com/anbobrowser/browser-env-check/blob/main/README.zh-CN.md">简体中文</a> ·
  <a href="https://www.anbobrowser.com/">AnBoBrowser Website</a>
</p>

```bash
# Instant 6-dimension audit inside your real browser (zero CDP intrusion)
npx browser-env-check serve --open
```

<p>
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/report-preview.png?v=1" alt="browser-env-check 6-dimension local audit report preview" width="860" />
</p>

</div>

> Credentials inside `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` are always redacted as `***` and never uploaded. All `serve` traffic stays strictly on `127.0.0.1`.

---

## How `browser-env-check` Compares

<p align="center">
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/vs-mainstream.png?v=1" alt="browser-env-check vs CreepJS, BrowserScan, Pixelscan, and Rebrowser" width="860" />
</p>

| Capability | CreepJS | BrowserScan | Pixelscan | Rebrowser Detector | **`browser-env-check`** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Egress vs. Timezone / Locale / `Date` Offset | Partial | Yes | Yes | No | **Yes** |
| Real HTTP Headers vs. JS + High-Entropy Client Hints | No | Yes | Partial | No | **Yes** (`serve` mode) |
| Window vs. Dedicated Web Worker Parity | Yes | Partial | No | No | **Yes** |
| `lieCount` (Descriptor / `toString` / Canvas Noise) | Yes | Partial | No | No | **Yes** |
| CDP `Runtime.enable` &amp; Automation Globals | Partial | Partial | No | Yes | **Yes** |
| WebRTC `host` / `srflx` Leak Check | Partial | Yes | Yes | No | **Yes** |
| **CLI + CI Gate (`--min-score`, Exit Code `2`)** | No | No | No | No | **Yes** |
| **Offline Flat HTML Report (`--html`)** | No | No | No | No | **Yes** |
| **Zero-Dependency Local MCP Server (6 Tools)** | No | No | No | No | **Yes** |

---

## The 6 Audit Dimensions (Weighted `S–D` Grade)

1. **Network &amp; Egress Alignment (20%)** — Egress IP vs. system/`Intl` timezone, `Intl` vs. `Date.getTimezoneOffset()` internal consistency, and HTTP `Accept-Language` vs. `navigator.languages`.
2. **Client Hints &amp; HTTP Headers (20%)** — HTTP `User-Agent` vs. JS `navigator.userAgent`, HTTP `Sec-CH-UA-Platform` vs. `userAgentData.platform`, and high-entropy `architecture`/`bitness` vs. WebGL GPU sanity checks.
3. **Worker vs. Window Parity (20%)** — Compares 8 fields (`userAgent`, `platform`, `language`, `languages`, `timeZone`, `hardwareConcurrency`, `deviceMemory`, `userAgentData.platform`) between `window` and a Dedicated Web Worker.
4. **API Integrity / `lieCount` (15%)** — Flags redefined own `webdriver` property descriptors, non-native `Function.prototype.toString`, non-native `HTMLCanvasElement.prototype.toDataURL`, and inconsistent dual-render Canvas hashes (noise injection).
5. **Automation &amp; CDP Leaks (15%)** — Detects `navigator.webdriver`, Playwright/Puppeteer/`cdc_*` globals, `outerWidth === 0`, SwiftShader/llvmpipe software WebGL, and optional `Runtime.enable` console side-effects.
6. **WebRTC ICE Exposure (10%)** — Flags unmasked LAN IPv4 `host` candidates and `srflx` public candidates diverging from HTTP egress (supports `--share` masking).

---

## Common Commands

```bash
# 1. Start zero-intrusion local 6-dimension audit site (captures real HTTP + Accept-CH)
npx browser-env-check serve --open

# 2. CI gate mode: exit code 2 if score < 85, export offline HTML report
npx browser-env-check serve --once --json --min-score 85 --html audit-report.html

# 3. Quick local timezone/locale vs. egress check
npx browser-env-check
npx browser-env-check --offline
npx browser-env-check --share

# 4. Scan localhost CDP ports & audit a live browser over WebSocket
npx browser-env-check scan
npx browser-env-check cdp 9222 --html cdp-report.html

# 5. Validate HTTP headers offline
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

---

## MCP Server Setup (Claude Code / Claude Desktop / Cursor / Windsurf)

```json
{
  "mcpServers": {
    "browser-env-check": {
      "command": "npx",
      "args": ["-y", "browser-env-check", "mcp"]
    }
  }
}
```

### Built-in MCP Tools (6)

| Tool | Description |
| :--- | :--- |
| `check_env_consistency` | Compare local timezone/locale and redacted proxy env vars against egress IP |
| `scan_cdp_browsers` | Discover running localhost Chrome, Playwright, or isolated browser CDP ports |
| `audit_cdp_browser` | Run the 6-dimension audit read-only over a localhost CDP WebSocket |
| `check_browser_headers` | Validate `User-Agent`, `Sec-CH-UA-Platform`, `Accept-Language`, timezone &amp; country |
| `audit_fingerprint_payload` | Score any supplied browser snapshot (+ optional HTTP headers &amp; egress) |
| `compare_profiles` | Compare two profile snapshots field-by-field to verify isolation or detect drift |

---

## Programmatic API (ESM)

```js
import {
  auditBrowserSnapshot,
  compareProfiles,
  startAuditServer,
  renderHtmlReport,
} from "browser-env-check";

const audit = auditBrowserSnapshot({
  snapshot,
  httpHeaders,
  egress,
  share: true,
});
console.log(audit.grade, audit.score, audit.lieCount);

const diff = compareProfiles(profileA, profileB);
```

---

## License

[MIT](./LICENSE) · Maintained by [AnBoBrowser](https://www.anbobrowser.com/)
