---
name: browser-env-check
description: Zero-dependency 6-dimension browser environment & CDP auditor (CLI + local zero-intrusion serve mode + MCP server). Audits egress vs. timezone/locale, HTTP vs. JS Client Hints, Web Worker parity, API integrity (lieCount, Canvas noise, toString), automation/CDP Runtime.enable side-effects, and WebRTC ICE exposure.
---

# browser-env-check

Use this skill to audit browser profiles, Playwright/Puppeteer sessions, or local desktop environments before running automated or sensitive web workflows.

## Commands

- `npx browser-env-check` — Check local timezone/locale and redacted proxy env vars against egress IP.
- `npx browser-env-check serve --open` — Start a local `127.0.0.1` zero-intrusion 6-dimension audit page that captures real HTTP headers + `Accept-CH` Client Hints + Worker parity + lie detection + WebRTC + CDP `Runtime.enable` probe.
- `npx browser-env-check serve --once --json --min-score 85` — Run a CI-gated single audit (exits with code `2` if score < `85`).
- `npx browser-env-check scan` — Scan localhost CDP ports (`9222, 9223, 9229, 9333, 9515, 9225`).
- `npx browser-env-check cdp 9222 --html report.html` — Run the 6-dimension audit over CDP WebSocket and export a flat HTML report.
- `npx browser-env-check headers --ua "<UA>" --lang "<Accept-Language>" --platform "<Sec-CH-UA-Platform>" --tz "<IANA TZ>" --country "<ISO2>"` — Validate HTTP header consistency.
- `npx -y browser-env-check mcp` — Start the stdio MCP server with 6 read-only tools (`check_env_consistency`, `scan_cdp_browsers`, `audit_cdp_browser`, `check_browser_headers`, `audit_fingerprint_payload`, `compare_profiles`).
