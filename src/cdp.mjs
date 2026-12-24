import { analyzeCdpAudit } from "./analyzer.mjs";
import { buildBrowserProbeExpression } from "./probe-script.mjs";

export const DEFAULT_CDP_PORTS = [9222, 9223, 9229, 9333, 9515, 9225];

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

function evaluateViaWebSocket(wsUrl, expression, timeoutMs = 8000) {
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
          params: { expression, returnByValue: true, awaitPromise: true },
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

export async function auditCdpEndpoint(target, { egress = null, share = false, timeoutMs = 8000 } = {}) {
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

  const probeExpr = buildBrowserProbeExpression({ enableCdpProbe: false });
  const snapshot = await evaluateViaWebSocket(wsUrl, probeExpr, timeoutMs);
  const report = analyzeCdpAudit({ snapshot, egress, share });
  return {
    endpoint: baseUrl,
    browser,
    ...report,
  };
}
