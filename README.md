<div align="center">

# browser-env-check

**Zero-dependency 6-dimension browser environment &amp; CDP auditor — Dedicated &amp; SharedWorker parity, WebGL GPU/OS sanity, TTS voice locales, `lieCount` tampering, CDP `Runtime.enable` leaks, WebRTC exposure, and zero-dep vector PDF export.**

<p>
  <a href="https://www.npmjs.com/package/browser-env-check"><img src="https://img.shields.io/npm/v/browser-env-check?style=flat-square&color=0958D9&labelColor=0F172A" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/browser-env-check"><img src="https://img.shields.io/npm/dm/browser-env-check?style=flat-square&color=0958D9&labelColor=0F172A" alt="npm downloads" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-0958D9?style=flat-square&labelColor=0F172A" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-0958D9?style=flat-square&labelColor=0F172A" alt="Zero Dependencies" />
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
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/demo.gif?v=3" alt="browser-env-check v0.3.0 live 6-dimension audit terminal demo" width="860" />
</p>

</div>

> Credentials inside `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` are always redacted as `***` and never uploaded. All `serve` traffic stays strictly on `127.0.0.1`.

---

## How `browser-env-check` Compares

<p align="center">
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/vs-mainstream.png?v=3" alt="browser-env-check v0.3.0 vs CreepJS, BrowserScan, Pixelscan, and Rebrowser" width="860" />
</p>

| Capability | CreepJS | BrowserScan | Pixelscan | Rebrowser | **`browser-env-check` v0.3.0** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Egress vs. Timezone / Locale / TTS Voices | Partial | Yes | Yes | No | **Yes** |
| Real HTTP Headers vs. JS + High-Entropy Hints | No | Yes | Partial | No | **Yes** (`serve` mode) |
| Window vs. Dedicated &amp; SharedWorker Parity | Partial | Partial | No | No | **Yes** |
| WebGL GPU vs. OS Cross-Layer Hardware Sanity | Partial | Partial | No | No | **Yes** |
| `lieCount` (Descriptors / `toString` / Canvas / Intl / WebGL) | Yes | Partial | No | No | **Yes** |
| CDP `Runtime.enable` &amp; Automation Globals | Partial | Partial | No | Yes | **Yes** |
| WebRTC `host` / `srflx` Leak Check | Partial | Yes | Yes | No | **Yes** |
| **Zero-Dep Vector PDF / HTML + Profile `diff`** | No | No | No | No | **Yes** |
| **CLI CI Gate (`--min-score`, Exit Code `2`) + 7-Tool MCP** | No | No | No | No | **Yes** |

---

## Common Commands

```bash
# 1. Start zero-intrusion local 6-dimension audit site (real HTTP + Accept-CH + Workers + WebRTC)
npx browser-env-check serve --open

# 2. CI gate mode: exit code 2 if score < 85, export zero-dep vector PDF & offline HTML report
npx browser-env-check serve --once --pdf audit.pdf --html audit.html --min-score 85

# 3. Audit a saved browser snapshot JSON offline
npx browser-env-check snapshot profile-a.json --pdf snapshot-audit.pdf

# 4. Compare two profile snapshots (16 fields + similarityPct + HTML/PDF diff)
npx browser-env-check diff profile-a.json profile-b.json --html diff.html

# 5. Scan localhost CDP ports & audit a live browser over WebSocket
npx browser-env-check scan
npx browser-env-check cdp 9222 --pdf cdp-report.pdf

# 6. Validate HTTP headers offline
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

<details>
<summary><strong>Preview offline HTML / PDF audit report</strong></summary>

<p align="center">
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/report-preview.png?v=1" alt="browser-env-check 6-dimension local audit report preview" width="860" />
</p>

</details>

---

## AI Agent Setup (Skills &amp; 7-Tool MCP Server)

```bash
npx skills add anbobrowser/browser-env-check
```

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

Or run via Docker (default `CMD ["mcp"]`, zero local Node.js required):

```json
{
  "mcpServers": {
    "browser-env-check": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "anbohq/browser-env-check"]
    }
  }
}
```

### Built-in MCP Tools (7, All Read-Only)

| Tool | Description |
| :--- | :--- |
| `check_env_consistency` | Compare local timezone/locale and redacted proxy env vars against egress IP |
| `scan_cdp_browsers` | Discover running localhost Chrome, Playwright, or isolated browser CDP ports |
| `audit_cdp_browser` | Run the 6-dimension audit read-only over a localhost CDP WebSocket |
| `check_browser_headers` | Validate `User-Agent`, `Sec-CH-UA-Platform`, `Accept-Language`, timezone &amp; country |
| `audit_fingerprint_payload` | Score any supplied browser snapshot (+ optional HTTP headers &amp; egress) |
| `compare_profiles` | Compare two profile snapshots across 16 fields with similarity percentage |
| `get_browser_probe_script` | Return the self-contained JS probe expression for Playwright / Puppeteer / DevTools |

---

## Programmatic API (ESM)

```js
import {
  auditBrowserSnapshot,
  compareProfiles,
  writeReportFile,
} from "browser-env-check";

const audit = auditBrowserSnapshot({ snapshot, httpHeaders, egress, share: true });
console.log(audit.grade, audit.score, audit.lieCount);

await writeReportFile("audit-report.pdf", "Live Browser Audit", audit);

const diff = compareProfiles(profileA, profileB);
await writeReportFile("profile-diff.pdf", "Profile Diff", diff);
```

---

## License

[MIT](./LICENSE) · Maintained by [AnBoBrowser](https://www.anbobrowser.com/)
