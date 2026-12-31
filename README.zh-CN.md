<div align="center">

# browser-env-check

**零依赖 6 维浏览器环境与 CDP 审计工具（CLI + 本地零侵入诊断站 + 7 工具 MCP Server）—— 覆盖出口/时区与系统语音包、真实 HTTP 与 Client Hints、Dedicated &amp; SharedWorker 一致性、WebGL GPU/OS 跨层核验、`lieCount` 篡改检测、CDP `Runtime.enable`、WebRTC 暴露与零依赖矢量 PDF 报告。**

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
  <a href="https://github.com/anbobrowser/browser-env-check/blob/main/README.md">English</a> ·
  <strong>简体中文</strong> ·
  <a href="https://www.anbobrowser.com/">AnBoBrowser 官网</a>
</p>

```bash
# 一键启动本地零侵入 6 维体检页（无需挂载 CDP，零污染真测）
npx browser-env-check serve --open
```

<p>
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/demo.gif?v=3" alt="browser-env-check v0.3.0 终端审计动态演示" width="860" />
</p>

</div>

> 代理环境变量中的账密会自动脱敏为 `***`；`serve` 模式仅监听本机 `127.0.0.1`，数据不离开本机。

---

## 与主流检测站对比

<p align="center">
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/vs-mainstream-zh.png?v=3" alt="browser-env-check v0.3.0 对比主流浏览器环境检测站" width="860" />
</p>

---

## 常用命令

```bash
# 1. 启动本地零侵入 6 维诊断页（捕获真实 HTTP 头、Client Hints、Dedicated/SharedWorker 与 WebRTC）
npx browser-env-check serve --open

# 2. CI 自动化门禁：总分低于 85 返回退出码 2，并导出矢量 PDF 与离线 HTML 报告
npx browser-env-check serve --once --pdf audit.pdf --html audit.html --min-score 85

# 3. 离线审计已保存的浏览器快照 JSON
npx browser-env-check snapshot profile-a.json --pdf snapshot-audit.pdf

# 4. 对比两份环境快照（16 项字段 + 相似度 + HTML/PDF 差异报告）
npx browser-env-check diff profile-a.json profile-b.json --html diff.html

# 5. 扫描本机 CDP 端口并审计运行中的浏览器
npx browser-env-check scan
npx browser-env-check cdp 9222 --pdf cdp-report.pdf

# 6. 离线校验 HTTP 请求头一致性
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

---

## AI Agent 接入（Skills &amp; 7 工具 MCP Server）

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

全部 7 个只读工具：`check_env_consistency`、`scan_cdp_browsers`、`audit_cdp_browser`、`check_browser_headers`、`audit_fingerprint_payload`、`compare_profiles`、`get_browser_probe_script`。

---

## 开源许可

[MIT](./LICENSE) · 由 [AnBoBrowser](https://www.anbobrowser.com/) 维护
