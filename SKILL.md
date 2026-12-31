---
name: browser-env-check
description: Zero-dependency 6-dimension browser environment & CDP auditor (CLI + local zero-intrusion serve mode + 7-tool MCP server). Audits egress vs. timezone/locale/TTS voices, HTTP vs. JS Client Hints, WebGL GPU/OS sanity, Dedicated & SharedWorker parity, API integrity (lieCount, Canvas noise, toString, Intl, WebGL), automation/CDP Runtime.enable leaks, screen geometry, WebRTC ICE exposure, profile diff, and vector PDF reports.
---

# browser-env-check

Use this skill to audit browser profiles, Playwright/Puppeteer sessions, or local desktop environments before running automated or sensitive web workflows.

## Commands

- `npx browser-env-check` — Check local timezone/locale and redacted proxy env vars against egress IP.
- `npx browser-env-check serve --open` — Start a local `127.0.0.1` zero-intrusion 6-dimension audit page (real HTTP + `Accept-CH` + Dedicated/SharedWorker + WebRTC + CDP `Runtime.enable` probe).
- `npx browser-env-check serve --once --pdf audit.pdf --min-score 85` — CI-gated single audit exporting a zero-dep vector PDF 1.4 report (exits with code `2` if score < `85`).
- `npx browser-env-check snapshot <file.json> --pdf out.pdf` — Audit a saved snapshot JSON offline.
- `npx browser-env-check diff <a.json> <b.json> --html diff.html` — Compare two snapshots across 16 fields with similarity percentage.
- `npx browser-env-check scan` — Scan localhost CDP ports (`9222, 9223, 9229, 9333, 9515, 9225`).
- `npx browser-env-check cdp 9222 --pdf cdp-report.pdf` — Run the 6-dimension audit over CDP WebSocket.
- `npx -y browser-env-check mcp` — Start the stdio MCP server with 7 read-only tools (`check_env_consistency`, `scan_cdp_browsers`, `audit_cdp_browser`, `check_browser_headers`, `audit_fingerprint_payload`, `compare_profiles`, `get_browser_probe_script`).
