import readline from "node:readline";
import { createRequire } from "node:module";
import { collectLocalEnv } from "./local-env.mjs";
import { fetchEgressInfo } from "./egress.mjs";
import {
  analyzeEnvironmentConsistency,
  analyzeHeaders,
  auditBrowserSnapshot,
  compareProfiles,
} from "./analyzer.mjs";
import { auditCdpEndpoint, DEFAULT_CDP_PORTS, scanCdpPorts } from "./cdp.mjs";
import { buildBrowserProbeExpression } from "./probe-script.mjs";

const require = createRequire(import.meta.url);
const PKG_VERSION = require("../package.json").version;

const SERVER_INFO = {
  name: "io.github.anbobrowser/browser-env-check",
  version: PKG_VERSION,
};

const TOOLS = [
  {
    name: "check_env_consistency",
    description:
      "Check consistency between local system timezone/locale, proxy env vars (redacted), and optional egress IP metadata.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        offline: { type: "boolean", description: "Skip remote egress IP lookup and inspect local environment only." },
        share: { type: "boolean", description: "Mask IP address in output for safe sharing." },
      },
    },
  },
  {
    name: "scan_cdp_browsers",
    description:
      "Scan localhost Chrome DevTools Protocol (CDP) ports to discover running Chrome, Playwright, or isolated browser instances.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        ports: {
          type: "array",
          items: { type: "integer" },
          description: "Optional list of localhost ports to scan (default: 9222, 9223, 9229, 9333, 9515, 9225).",
        },
      },
    },
  },
  {
    name: "audit_cdp_browser",
    description:
      "Connect read-only to a localhost CDP endpoint (port or URL) and run the 6-dimension audit (egress alignment, Client Hints, Dedicated & SharedWorker parity, GPU/OS sanity, lieCount, automation flags, and WebRTC).",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      required: ["target"],
      properties: {
        target: { type: "string", description: "Local CDP port (e.g. '9222') or http://127.0.0.1:9222 endpoint." },
        offline: { type: "boolean", description: "Skip remote egress IP lookup during comparison." },
        share: { type: "boolean", description: "Mask egress IP in output." },
      },
    },
  },
  {
    name: "check_browser_headers",
    description:
      "Validate consistency among User-Agent, Sec-CH-UA-Platform, Accept-Language, timezone, and target country code.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        userAgent: { type: "string", description: "User-Agent header value." },
        acceptLanguage: { type: "string", description: "Accept-Language header value (e.g. en-US,en;q=0.9)." },
        secChUaPlatform: { type: "string", description: "Sec-CH-UA-Platform header value (e.g. Windows)." },
        timeZone: { type: "string", description: "IANA timezone (e.g. America/New_York)." },
        countryCode: { type: "string", description: "ISO alpha-2 country code (e.g. US)." },
      },
    },
  },
  {
    name: "audit_fingerprint_payload",
    description:
      "Run the full 6-dimension audit (network/egress & TTS voices, Client Hints/headers & GPU/OS sanity, Dedicated & SharedWorker parity, lieCount, automation/CDP & screen geometry, WebRTC) on any supplied browser snapshot payload.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      required: ["snapshot"],
      properties: {
        snapshot: { type: "object", description: "Browser environment snapshot object." },
        httpHeaders: { type: "object", description: "Optional HTTP request headers captured server-side." },
        egress: { type: "object", description: "Optional egress metadata ({ ip, countryCode, timeZone })." },
        share: { type: "boolean", description: "Mask IP addresses in output." },
      },
    },
  },
  {
    name: "compare_profiles",
    description:
      "Compare two browser environment snapshots across 16 fields to verify isolation, calculate similarity percentage, or detect fingerprint drift.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      required: ["profileA", "profileB"],
      properties: {
        profileA: { type: "object", description: "First browser profile snapshot." },
        profileB: { type: "object", description: "Second browser profile snapshot." },
      },
    },
  },
  {
    name: "get_browser_probe_script",
    description:
      "Return the self-contained zero-dependency browser JS probe expression for Playwright, Puppeteer, or DevTools console evaluation.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        enableCdpProbe: {
          type: "boolean",
          description: "Include the optional CDP Runtime.enable console.debug side-effect probe (default: false).",
        },
      },
    },
  },
];

export async function handleMcpRequest(msg) {
  if (!msg || typeof msg !== "object") return null;
  const { id, method, params } = msg;

  if (id === undefined || id === null) return null;

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    try {
      let data;
      if (name === "check_env_consistency") {
        const localEnv = collectLocalEnv();
        const egress = args.offline ? null : await fetchEgressInfo().catch(() => null);
        data = analyzeEnvironmentConsistency({ localEnv, egress, share: Boolean(args.share) });
      } else if (name === "scan_cdp_browsers") {
        const ports = Array.isArray(args.ports) && args.ports.length ? args.ports : DEFAULT_CDP_PORTS;
        data = { instances: await scanCdpPorts(ports) };
      } else if (name === "audit_cdp_browser") {
        if (!args.target) throw new Error("Missing required parameter: target");
        const egress = args.offline ? null : await fetchEgressInfo().catch(() => null);
        data = await auditCdpEndpoint(args.target, { egress, share: Boolean(args.share) });
      } else if (name === "check_browser_headers") {
        data = analyzeHeaders({
          userAgent: args.userAgent || "",
          acceptLanguage: args.acceptLanguage || "",
          secChUaPlatform: args.secChUaPlatform || "",
          timeZone: args.timeZone || "",
          countryCode: args.countryCode || "",
        });
      } else if (name === "audit_fingerprint_payload") {
        if (!args.snapshot || typeof args.snapshot !== "object") {
          throw new Error("Missing required object parameter: snapshot");
        }
        data = auditBrowserSnapshot({
          snapshot: args.snapshot,
          httpHeaders: args.httpHeaders || null,
          egress: args.egress || null,
          share: Boolean(args.share),
          mode: "browser",
        });
      } else if (name === "compare_profiles") {
        if (!args.profileA || !args.profileB) {
          throw new Error("Missing required parameters: profileA and profileB");
        }
        data = compareProfiles(args.profileA, args.profileB);
      } else if (name === "get_browser_probe_script") {
        const expression = buildBrowserProbeExpression({ enableCdpProbe: Boolean(args.enableCdpProbe) });
        data = {
          version: PKG_VERSION,
          enableCdpProbe: Boolean(args.enableCdpProbe),
          usage: "Evaluate inside page.evaluate(...) or DevTools console, then pass the result to audit_fingerprint_payload.",
          expression,
        };
      } else {
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Error: ${err.message}` }],
        },
      };
    }
  }

  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = await handleMcpRequest(msg);
      if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message } })}\n`
      );
    }
  });
}
