/**
 * Generates a zero-dependency async IIFE that collects 6-dimension browser
 * environment signals directly inside a real browser page context:
 *   1. Runtime / navigator / locale / timezone vs Date.getTimezoneOffset()
 *   2. User-Agent + low & high-entropy Client Hints (userAgentData)
 *   3. Dedicated Web Worker parity (Window vs WorkerNavigator)
 *   4. Lie detection (webdriver descriptor, Function.prototype.toString, Canvas noise)
 *   5. Automation globals + optional CDP Runtime.enable side-effect probe
 *   6. WebRTC ICE candidates (host LAN / srflx public IP exposure)
 */
export function buildBrowserProbeExpression({ enableCdpProbe = false } = {}) {
  const cdpFlag = enableCdpProbe ? "true" : "false";
  return `(async () => {
  const ENABLE_CDP_PROBE = ${cdpFlag};

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function isNativeFn(fn) {
    if (typeof fn !== "function") return null;
    try {
      const s = Function.prototype.toString.call(fn);
      return /\\[native code\\]/.test(s);
    } catch {
      return false;
    }
  }

  // 1. Core navigator & timezone signals
  const intlTz = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; }
  })();
  const dateTzOffsetMin = (() => {
    try { return -new Date().getTimezoneOffset(); } catch { return null; }
  })();
  const expectedTzOffsetMin = (() => {
    try {
      if (!intlTz) return null;
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: intlTz,
        timeZoneName: "shortOffset",
      }).formatToParts(now);
      const val = parts.find((p) => p.type === "timeZoneName")?.value || "";
      const m = val.match(/GMT([+-])(\\d{1,2})(?::(\\d{2}))?/);
      if (!m) return val === "GMT" || val === "UTC" ? 0 : null;
      const sign = m[1] === "-" ? -1 : 1;
      return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
    } catch { return null; }
  })();

  // 2. Client Hints (low + high entropy)
  let highEntropy = null;
  let chPlatform = "";
  try {
    if (navigator.userAgentData) {
      chPlatform = navigator.userAgentData.platform || "";
      if (typeof navigator.userAgentData.getHighEntropyValues === "function") {
        highEntropy = await Promise.race([
          navigator.userAgentData.getHighEntropyValues([
            "architecture",
            "bitness",
            "model",
            "platform",
            "platformVersion",
            "fullVersionList",
            "wow64",
          ]),
          new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
        ]);
      }
    }
  } catch {
    highEntropy = null;
  }

  // 3. WebGL renderer
  let webglRenderer = "";
  let webglVendor = "";
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      webglRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : String(gl.getParameter(gl.RENDERER) || "");
      webglVendor = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || "") : String(gl.getParameter(gl.VENDOR) || "");
    }
  } catch {}

  // 4. Lie detection (descriptor, native toString, dual-render Canvas noise)
  const lies = [];
  const wdOwnDesc = Object.getOwnPropertyDescriptor(navigator, "webdriver");
  const wdProtoDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), "webdriver");
  if (wdOwnDesc) {
    lies.push({ id: "webdriver_own_prop", detail: "navigator.webdriver is redefined as an own property on the instance" });
  }
  if (wdProtoDesc && wdProtoDesc.get && isNativeFn(wdProtoDesc.get) === false) {
    lies.push({ id: "webdriver_getter_tampered", detail: "Navigator.prototype.webdriver getter is not native code" });
  }

  let toStringTampered = false;
  try {
    const ts = Function.prototype.toString.call(Function.prototype.toString);
    if (!/\\[native code\\]/.test(ts)) {
      toStringTampered = true;
      lies.push({ id: "function_tostring_tampered", detail: "Function.prototype.toString does not report native code" });
    }
  } catch {
    toStringTampered = true;
  }

  let canvasHashA = "";
  let canvasHashB = "";
  let canvasNoiseDetected = false;
  try {
    const draw = () => {
      const cv = document.createElement("canvas");
      cv.width = 220;
      cv.height = 48;
      const ctx = cv.getContext("2d");
      if (!ctx) return "";
      ctx.textBaseline = "top";
      ctx.font = "14px Arial, sans-serif";
      ctx.fillStyle = "#0958d9";
      ctx.fillRect(10, 6, 90, 26);
      ctx.fillStyle = "#ffffff";
      ctx.fillText("browser-env-check", 14, 12);
      ctx.strokeStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(170, 24, 14, 0, Math.PI * 1.6);
      ctx.stroke();
      return fnv1a(cv.toDataURL());
    };
    canvasHashA = draw();
    canvasHashB = draw();
    if (canvasHashA && canvasHashB && canvasHashA !== canvasHashB) {
      canvasNoiseDetected = true;
      lies.push({ id: "canvas_noise_injection", detail: "Identical consecutive canvas renders produced different hashes" });
    }
  } catch {}

  const canvasGetDataNative = (() => {
    try { return isNativeFn(HTMLCanvasElement.prototype.toDataURL); } catch { return null; }
  })();
  if (canvasGetDataNative === false) {
    lies.push({ id: "canvas_todataurl_tampered", detail: "HTMLCanvasElement.prototype.toDataURL is not native code" });
  }

  // 5. Automation globals + optional CDP Runtime.enable side-effect probe
  const automationGlobals = [];
  const candidates = [
    "__playwright__binding__",
    "__pw_manual",
    "__PW_inspect",
    "__puppeteer_evaluation_script__",
    "__nightmare",
    "_phantom",
    "callPhantom",
    "domAutomation",
    "domAutomationController",
  ];
  for (const key of candidates) {
    try { if (key in window) automationGlobals.push(key); } catch {}
  }
  try {
    for (const k of Object.keys(document)) {
      if (/^cdc_|^\\$cdc_/.test(k)) automationGlobals.push("document." + k);
    }
  } catch {}

  let cdpRuntimeEnableDetected = null;
  if (ENABLE_CDP_PROBE) {
    try {
      let triggered = false;
      const err = new Error("cdp-probe");
      Object.defineProperty(err, "stack", {
        configurable: true,
        get() {
          triggered = true;
          return "";
        },
      });
      console.debug(err);
      cdpRuntimeEnableDetected = triggered;
    } catch {
      cdpRuntimeEnableDetected = null;
    }
  }

  // 6. Dedicated Web Worker parity
  let workerSnapshot = null;
  let workerError = "";
  try {
    if (typeof Worker === "function" && typeof Blob === "function" && typeof URL?.createObjectURL === "function") {
      const workerCode = \`
        self.onmessage = async () => {
          let chPlatform = "";
          try {
            if (self.navigator.userAgentData) chPlatform = self.navigator.userAgentData.platform || "";
          } catch {}
          let tz = "";
          try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
          self.postMessage({
            userAgent: self.navigator.userAgent || "",
            platform: self.navigator.platform || "",
            language: self.navigator.language || "",
            languages: Array.isArray(self.navigator.languages) ? Array.from(self.navigator.languages) : [],
            hardwareConcurrency: self.navigator.hardwareConcurrency || 0,
            deviceMemory: self.navigator.deviceMemory || 0,
            userAgentDataPlatform: chPlatform,
            timeZone: tz,
          });
        };
      \`;
      const blob = new Blob([workerCode], { type: "application/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      workerSnapshot = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          workerError = "worker_timeout";
          resolve(null);
        }, 1200);
        worker.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data || null);
        };
        worker.onerror = (err) => {
          clearTimeout(timer);
          workerError = err?.message || "worker_error";
          resolve(null);
        };
        worker.postMessage("collect");
      });
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    } else {
      workerError = "worker_unsupported";
    }
  } catch (err) {
    workerError = err?.message || "worker_blocked";
  }

  // 7. WebRTC ICE candidates (STUN-free local interface + optional srflx if browser emits it)
  let webrtcCandidates = [];
  let webrtcSupported = typeof RTCPeerConnection === "function";
  if (webrtcSupported) {
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel("env-check");
      const seen = new Set();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 900);
        pc.onicecandidate = (evt) => {
          if (!evt.candidate) {
            clearTimeout(timer);
            resolve();
            return;
          }
          const cand = evt.candidate.candidate || "";
          const m = cand.match(/candidate:\\S+\\s+\\d+\\s+(\\w+)\\s+\\d+\\s+([\\da-fA-F.:-]+|[^\\s]+\\.local)\\s+(\\d+)\\s+typ\\s+(\\w+)/);
          if (m) {
            const addr = m[2];
            const type = m[4];
            const key = type + ":" + addr;
            if (!seen.has(key)) {
              seen.add(key);
              webrtcCandidates.push({ type, address: addr, protocol: m[1].toLowerCase() });
            }
          }
        };
        pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => {
          clearTimeout(timer);
          resolve();
        });
      });
      pc.close();
    } catch {}
  }

  return {
    userAgent: navigator.userAgent || "",
    userAgentDataPlatform: chPlatform,
    userAgentDataHighEntropy: highEntropy,
    platform: navigator.platform || "",
    language: navigator.language || "",
    languages: Array.isArray(navigator.languages) ? Array.from(navigator.languages) : [],
    timeZone: intlTz,
    dateTzOffsetMin,
    expectedTzOffsetMin,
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
    webglVendor,
    canvasHash: canvasHashA,
    canvasNoiseDetected,
    toStringTampered,
    lies,
    automationGlobals,
    cdpRuntimeEnableDetected,
    worker: workerSnapshot,
    workerError: workerError || null,
    webrtcSupported,
    webrtcCandidates,
  };
})()`;
}
