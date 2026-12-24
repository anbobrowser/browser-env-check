<div align="center">

# browser-env-check

**零依赖 6 维浏览器环境与 CDP 审计工具（CLI + 本地零侵入诊断站 + MCP Server）—— 覆盖出口与时区/语言对齐、真实 HTTP 与 Client Hints 交叉核验、Web Worker 一致性、`lieCount` 篡改检测、CDP `Runtime.enable` 探针与 WebRTC 暴露检测。**

<p>
  <img src="https://img.shields.io/badge/node-%3E%3D20-0958D9?style=flat-square&labelColor=0F172A" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-0958D9?style=flat-square&labelColor=0F172A" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/version-0.2.0-0958D9?style=flat-square&labelColor=0F172A" alt="v0.2.0" />
  <img src="https://img.shields.io/badge/license-MIT-0958D9?style=flat-square&labelColor=0F172A" alt="MIT License" />
  <a href="https://www.anbobrowser.com/"><img src="https://img.shields.io/badge/website-anbobrowser.com-0958D9?style=flat-square&labelColor=0F172A" alt="AnBoBrowser" /></a>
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
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/report-preview.png?v=1" alt="browser-env-check 6 维本地检测报告预览" width="860" />
</p>

</div>

> 代理环境变量中的账密会自动脱敏为 `***`；`serve` 模式仅监听本机 `127.0.0.1`，数据不离开本机。

---

## 与主流检测站对比

<p align="center">
  <img src="https://raw.githubusercontent.com/anbobrowser/browser-env-check/main/assets/vs-mainstream-zh.png?v=1" alt="browser-env-check 对比主流浏览器环境检测站" width="860" />
</p>

| 检测能力 | CreepJS | BrowserScan | Pixelscan | Rebrowser Detector | **`browser-env-check`** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 出口 vs 时区 / 语言 / `Date` 偏移 | 部分 | 是 | 是 | 否 | **是** |
| 真实 HTTP 头 vs JS + High-Entropy Client Hints | 否 | 是 | 部分 | 否 | **是**（`serve` 模式） |
| Window vs Dedicated Web Worker 一致性 | 是 | 部分 | 否 | 否 | **是** |
| `lieCount`（描述符 / `toString` / Canvas 噪点） | 是 | 部分 | 否 | 否 | **是** |
| CDP `Runtime.enable` 与自动化全局变量 | 部分 | 部分 | 否 | 是 | **是** |
| WebRTC `host` / `srflx` 泄漏检测 | 部分 | 是 | 是 | 否 | **是** |
| **CLI + CI 门禁（`--min-score`，退出码 `2`）** | 否 | 否 | 否 | 否 | **是** |
| **离线扁平 HTML 报告导出（`--html`）** | 否 | 否 | 否 | 否 | **是** |
| **零依赖本地 MCP Server（6 个只读工具）** | 否 | 否 | 否 | 否 | **是** |

---

## 常用命令

```bash
# 1. 启动本地零侵入 6 维诊断页（捕获真实 HTTP 头与 Accept-CH）
npx browser-env-check serve --open

# 2. CI 自动化门禁：总分低于 85 返回退出码 2，并导出离线 HTML 报告
npx browser-env-check serve --once --json --min-score 85 --html audit-report.html

# 3. 本机环境与出口快速自检
npx browser-env-check
npx browser-env-check --offline
npx browser-env-check --share

# 4. 扫描本机 CDP 端口并审计运行中的浏览器
npx browser-env-check scan
npx browser-env-check cdp 9222 --html cdp-report.html

# 5. 离线校验 HTTP 请求头一致性
npx browser-env-check headers \
  --ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" \
  --platform "Windows" \
  --lang "en-US,en;q=0.9" \
  --tz "America/New_York" \
  --country "US"
```

---

## MCP Server 配置（6 个只读工具）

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

包括：`check_env_consistency`、`scan_cdp_browsers`、`audit_cdp_browser`、`check_browser_headers`、`audit_fingerprint_payload`、`compare_profiles`。

---

## 开源许可

[MIT](./LICENSE) · 由 [AnBoBrowser](https://www.anbobrowser.com/) 维护
