import { analyzeCdpAudit } from "./analyzer.mjs";

export const DEFAULT_CDP_PORTS = [9222, 9223, 9229, 9333, 9515, 9225];

const AUDIT_EXPRESSION = `(() => {
  let webglRenderer = "";
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      webglRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : String(gl.getParameter(gl.RENDERER) || "");
    }
  } catch {}
  return {
    userAgent: navigator.userAgent || "",
    userAgentDataPlatform: (navigator.userAgentData && navigator.userAgentData.platform) || "",
    platform: navigator.platform || "",
    language: navigator.language || "",
    languages: Array.isArray(navigator.languages) ? Array.from(navigator.languages) : [],
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    webdriver: Boolean(navigator.webdriver),
    hardwareConcurrency: navigator.hardwareConcurrency || 0,
    deviceMemory: navigator.deviceMemory || 0,
    innerWidth: window.innerWidth || 0,
    innerHeight: window.innerHeight || 0,
    outerWidth: window.outerWidth || 0,
    outerHeight: window.outerHeight || 0,
    screenWidth: window.screen ? window.screen.width : 0,
    screenHeight: window.screen ? window.screen.height : 0,
    webglRenderer,
  };
})()`;

async function fetchJson(url, timeoutMs = 1500) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${url}`);
  return resp.json();
}

export async function probeCdpPort(port, { host = "127.0.0.1", timeoutMs = 800 } = {}) {
  const baseUrl = `http://${host}:${port}`;
  try {
    const version = await fetchJson(`${baseUrl}/json/version`, timeoutMs);
    if (!version || (!version.Browser && !version.webSocketDebuggerUrl)) return null;
    let targets = [];
    try {
      const list = await fetchJson(`${baseUrl}/json/list`, timeoutMs);
      if (Array.isArray(list)) {
        targets = list
          .filter((t) => t.type === "page")
          .slice(0, 5)
          .map((t) => ({ id: t.id, title: t.title, url: t.url, webSocketDebuggerUrl: t.webSocketDebuggerUrl }));
      }
    } catch {
      // Optional
    }
    return {
      host,
      port,
      baseUrl,
      browser: version.Browser || "Unknown",
      protocolVersion: version["Protocol-Version"] || "",
      userAgent: version["User-Agent"] || "",
      webSocketDebuggerUrl: version.webSocketDebuggerUrl || "",
      pages: targets,
    };
  } catch {
    return null;
  }
}

export async function scanCdpPorts(ports = DEFAULT_CDP_PORTS, { host = "127.0.0.1", timeoutMs = 800 } = {}) {
  const uniquePorts = [...new Set(ports.map((p) => Number(p)).filter((p) => Number.isInteger(p) && p > 0 && p <= 65535))];
  const results = await Promise.all(uniquePorts.map((port) => probeCdpPort(port, { host, timeoutMs })));
  return results.filter(Boolean);
}

function normalizeCdpBaseUrl(target) {
  if (/^\d+$/.test(String(target))) return `http://127.0.0.1:${target}`;
  return String(target).replace(/\/+$/, "");
}

function evaluateViaWebSocket(wsUrl, expression, timeoutMs = 5000) {
  if (typeof WebSocket !== "function") {
    throw new Error("Node.js WebSocket global not available (requires Node.js >= 22 or --experimental-websocket)");
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error(`CDP WebSocket timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.addEventListener("open", () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression, returnByValue: true },
        })
      );
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.id !== 1) return;
        clearTimeout(timer);
        try { ws.close(); } catch {}
        if (msg.error) {
          reject(new Error(msg.error.message || "CDP Runtime.evaluate error"));
          return;
        }
        const value = msg.result?.result?.value;
        if (!value || typeof value !== "object") {
          reject(new Error("Empty evaluation result from CDP target"));
          return;
        }
        resolve(value);
      } catch (err) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        reject(err);
      }
    });

    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(`Failed to connect to CDP WebSocket: ${wsUrl}`));
    });
  });
}

export async function auditCdpEndpoint(target, { egress = null, share = false, timeoutMs = 5000 } = {}) {
  const baseUrl = normalizeCdpBaseUrl(target);
  let wsUrl = "";
  let browser = "";

  if (baseUrl.startsWith("ws://") || baseUrl.startsWith("wss://")) {
    wsUrl = baseUrl;
  } else {
    const version = await fetchJson(`${baseUrl}/json/version`, timeoutMs);
    browser = version?.Browser || "";
    const pages = await fetchJson(`${baseUrl}/json/list`, timeoutMs).catch(() => []);
    const pageTarget = Array.isArray(pages)
      ? pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl)
      : null;
    wsUrl = pageTarget?.webSocketDebuggerUrl || version?.webSocketDebuggerUrl || "";
  }

  if (!wsUrl) {
    throw new Error(`No debuggable page WebSocket URL found at ${baseUrl}`);
  }

  const snapshot = await evaluateViaWebSocket(wsUrl, AUDIT_EXPRESSION, timeoutMs);
  const report = analyzeCdpAudit({ snapshot, egress, share });
  return {
    endpoint: baseUrl,
    browser,
    ...report,
  };
}
