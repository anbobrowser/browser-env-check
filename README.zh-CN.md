<div align="center">

# browser-env-check

**零依赖 Node.js CLI 与 stdio MCP Server —— 一行命令排查浏览器环境一致性：出口与时区/语言错位、CDP `navigator.webdriver` 暴露、UA 与 Client Hints 冲突。**

<p>
  <img src="https://img.shields.io/badge/node-%3E%3D20-0958D9?style=flat-square&labelColor=0F172A" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-0958D9?style=flat-square&labelColor=0F172A" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/license-MIT-0958D9?style=flat-square&labelColor=0F172A" alt="MIT License" />
  <a href="https://www.anbobrowser.com/"><img src="https://img.shields.io/badge/website-anbobrowser.com-0958D9?style=flat-square&labelColor=0F172A" alt="AnBoBrowser" /></a>
</p>

<p>
  <a href="https://github.com/anbobrowser/browser-env-check/blob/main/README.md">English</a> ·
  <strong>简体中文</strong> ·
  <a href="https://www.anbobrowser.com/">AnBoBrowser 官网</a>
</p>

```bash
npx browser-env-check
```

</div>

> 代理环境变量（`HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`）中的账密会自动脱敏为 `***`，绝不上传。

---

## 为什么需要它

在调试 Playwright / Puppeteer 自动化脚本或多配置隔离浏览器环境时，只查出口 IP 往往不够。**出口地区**、**系统/Intl 时区**、**浏览器语言头**、**`navigator.webdriver` 标记** 以及 **Client Hints（`Sec-CH-UA-Platform`）** 之间的微小冲突，常常才是导致异常验证或会话中断的原因。

`browser-env-check` 为开发者与 AI Agent 提供零依赖的一键体检报告和 `S–D` 一致性评级。

---

## 常用命令

```bash
# 对比本机时区/语言环境与当前出口 IP 信息
npx browser-env-check

# 离线模式（仅检查本机配置，不发起网络请求）
npx browser-env-check --offline

# 分享脱敏模式（将出口 IP 打码为 a.b.*.*）
npx browser-env-check --share

# 扫描本机 Chrome DevTools Protocol (CDP) 调试端口
npx browser-env-check scan

# 只读审计正在运行的浏览器 CDP 实例（需 Node.js >= 22 原生 WebSocket）
npx browser-env-check cdp 9222

# 直接校验 HTTP 请求头一致性
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

任意命令追加 `--json` 即可输出结构化 JSON，方便接入脚本或 CI。

---

## MCP Server 配置（Claude Code / Claude Desktop / Cursor / Windsurf）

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

### 内置 4 个只读 MCP 工具

| 工具名 | 说明 |
| :--- | :--- |
| `check_env_consistency` | 对比本机时区/语言、脱敏后的代理环境变量与公网出口信息 |
| `scan_cdp_browsers` | 扫描本机 CDP 调试端口，发现正在运行的 Chrome / Playwright / 隔离浏览器 |
| `audit_cdp_browser` | 通过 CDP WebSocket 只读审计 `webdriver`、UA/Client Hints、时区、语言与 WebGL 渲染器 |
| `check_browser_headers` | 校验 `User-Agent`、`Sec-CH-UA-Platform`、`Accept-Language`、时区与目标国家是否一致 |

---

## 开源许可

[MIT](./LICENSE) · 由 [AnBoBrowser](https://www.anbobrowser.com/) 维护
