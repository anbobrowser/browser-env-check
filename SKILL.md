---
name: browser-env-check
description: Audit browser environment consistency (egress vs. system timezone/locale, proxy env redaction), scan localhost CDP ports, inspect live browser flags (navigator.webdriver, UA vs. Client Hints, WebGL), and validate request header alignment with zero dependencies.
---

# browser-env-check

Use this skill to diagnose mismatches in browser profiles, Playwright/Puppeteer automation sessions, or local desktop environments before running web workflows.

## Commands

- `npx browser-env-check` — Check local timezone/locale and proxy env variables against current egress IP metadata.
- `npx browser-env-check --offline` — Inspect local system settings only without making network requests.
- `npx browser-env-check --share` — Mask egress IP (`a.b.*.*`) for safe screenshot sharing.
- `npx browser-env-check scan` — Scan localhost CDP debugging ports (`9222, 9223, 9229, 9333, 9515, 9225`).
- `npx browser-env-check cdp 9222` — Connect read-only to a localhost CDP browser and audit `navigator.webdriver`, `userAgentData.platform`, `Intl` timezone, `navigator.languages`, and WebGL renderer.
- `npx browser-env-check headers --ua "<UA>" --lang "<Accept-Language>" --platform "<Sec-CH-UA-Platform>" --tz "<IANA TZ>" --country "<ISO2>"` — Verify HTTP header consistency.
- `npx -y browser-env-check mcp` — Start the zero-dependency stdio MCP server exposing `check_env_consistency`, `scan_cdp_browsers`, `audit_cdp_browser`, and `check_browser_headers`.

Always append `--json` when structured output is needed.
