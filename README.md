<div align="center">

# browser-env-check

**Zero-dependency Node.js CLI &amp; stdio MCP server to audit browser environment consistency — catch timezone/locale mismatches, CDP `navigator.webdriver` flags, and User-Agent vs. Client Hints conflicts in one command.**

<p>
  <img src="https://img.shields.io/badge/node-%3E%3D20-0958D9?style=flat-square&labelColor=0F172A" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-0958D9?style=flat-square&labelColor=0F172A" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/license-MIT-0958D9?style=flat-square&labelColor=0F172A" alt="MIT License" />
  <a href="https://www.anbobrowser.com/"><img src="https://img.shields.io/badge/website-anbobrowser.com-0958D9?style=flat-square&labelColor=0F172A" alt="AnBoBrowser" /></a>
</p>

<p>
  <strong>English</strong> ·
  <a href="https://github.com/anbobrowser/browser-env-check/blob/main/README.zh-CN.md">简体中文</a> ·
  <a href="https://www.anbobrowser.com/">AnBoBrowser Website</a>
</p>

```bash
npx browser-env-check
```

</div>

> Credentials inside `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` are always redacted as `***` and never uploaded.

---

## Why `browser-env-check`

When debugging browser automation (Playwright, Puppeteer, CDP) or isolated multi-profile desktop setups, an IP lookup alone misses half the story. Subtle mismatches between **egress region**, **system/Intl timezone**, **browser language headers**, **`navigator.webdriver`**, and **Client Hints (`Sec-CH-UA-Platform`)** frequently cause broken sessions or unexpected challenges.

`browser-env-check` gives developers and AI agents a fast, zero-dependency audit report with an `S–D` consistency grade.

---

## Common Commands

```bash
# Check local timezone/locale vs. current egress IP metadata
npx browser-env-check

# Offline mode (local system inspection only, no network calls)
npx browser-env-check --offline

# Mask IP address (a.b.*.*) for safe screenshot sharing
npx browser-env-check --share

# Scan localhost Chrome DevTools Protocol (CDP) debug ports
npx browser-env-check scan

# Audit a running browser over CDP (read-only Runtime.evaluate)
npx browser-env-check cdp 9222

# Validate HTTP header consistency directly
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

Add `--json` to any command for structured output in CI pipelines or scripts.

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

### Built-in MCP Tools (4)

| Tool | Description |
| :--- | :--- |
| `check_env_consistency` | Compare local timezone/locale and redacted proxy env vars against egress IP metadata |
| `scan_cdp_browsers` | Discover running localhost Chrome, Playwright, or isolated browser CDP ports |
| `audit_cdp_browser` | Connect read-only via CDP WebSocket and audit `webdriver`, UA/Client Hints, timezone, language, and WebGL renderer |
| `check_browser_headers` | Validate consistency across `User-Agent`, `Sec-CH-UA-Platform`, `Accept-Language`, timezone, and target country |

---

## Programmatic API (ESM)

```js
import {
  collectLocalEnv,
  analyzeEnvironmentConsistency,
  analyzeHeaders,
  scanCdpPorts,
} from "browser-env-check";

const localEnv = collectLocalEnv();
const envReport = analyzeEnvironmentConsistency({ localEnv, egress: null });
const headerReport = analyzeHeaders({
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
  secChUaPlatform: "Windows",
  acceptLanguage: "en-US,en;q=0.9",
  timeZone: "America/New_York",
  countryCode: "US",
});
const browsers = await scanCdpPorts();
```

---

## License

[MIT](./LICENSE) · Maintained by [AnBoBrowser](https://www.anbobrowser.com/)
