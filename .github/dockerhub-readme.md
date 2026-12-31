# AnBoBrowser Environment Check CLI & MCP Server

Zero-dependency 6-dimension browser environment & CDP auditor delivering real HTTP vs. JS Client Hints validation, Dedicated & SharedWorker parity, WebGL GPU/OS hardware sanity checks, TTS voice locale alignment, `lieCount` tampering detection, CDP `Runtime.enable` & WebRTC checks, profile `diff`, and zero-dependency vector **PDF / HTML** reports.

- **Official Website**: [anbobrowser.com](https://www.anbobrowser.com/)
- **GitHub Repository**: [github.com/anbobrowser/browser-env-check](https://github.com/anbobrowser/browser-env-check)
- **npm Package**: [browser-env-check](https://www.npmjs.com/package/browser-env-check)
- **Glama MCP Directory**: [glama.ai/mcp/servers/anbobrowser/browser-env-check](https://glama.ai/mcp/servers/anbobrowser/browser-env-check)

## Run as an MCP Server (Default Container Command)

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

## License

MIT — Maintained by [AnBoBrowser](https://www.anbobrowser.com/)
