import {
  COUNTRY_LOCALE_HINTS,
  maskIp,
  parseAcceptLanguage,
  primaryLangSubtag,
} from "./local-env.mjs";

const DIMENSION_WEIGHTS = {
  network_egress: 0.2,
  client_hints_headers: 0.2,
  worker_parity: 0.2,
  lie_detection: 0.15,
  automation_cdp: 0.15,
  webrtc: 0.1,
};

function gradeFromScore(score) {
  if (score >= 95) return "S";
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  return "D";
}

function timezoneRegionMatch(localTz, egressTz, countryCode) {
  if (!localTz) return { status: "unknown", reason: "Local timezone unavailable" };
  if (egressTz && localTz.toLowerCase() === egressTz.toLowerCase()) {
    return { status: "pass", reason: `Exact timezone match (${localTz})` };
  }
  const hint = COUNTRY_LOCALE_HINTS[countryCode];
  if (hint && hint.tzPrefixes.some((prefix) => localTz.startsWith(prefix))) {
    return {
      status: "warn",
      reason: `Same region (${localTz}), differs from egress city timezone (${egressTz || "unknown"})`,
    };
  }
  if (egressTz) {
    const localArea = localTz.split("/")[0];
    const egressArea = egressTz.split("/")[0];
    if (localArea && localArea === egressArea) {
      return {
        status: "warn",
        reason: `Same continent (${localArea}) but different zone: local=${localTz}, egress=${egressTz}`,
      };
    }
  }
  return {
    status: "fail",
    reason: `Timezone mismatch: local=${localTz}, egress=${egressTz || countryCode || "unknown"}`,
  };
}

function localeMatch(localeTags, countryCode) {
  if (!countryCode) return { status: "unknown", reason: "Egress country code unavailable" };
  const hint = COUNTRY_LOCALE_HINTS[countryCode];
  if (!hint) return { status: "unknown", reason: `No default language hint for country ${countryCode}` };
  const primary = primaryLangSubtag(localeTags[0] || "");
  if (!primary) return { status: "unknown", reason: "Locale / Accept-Language not provided" };
  if (hint.langs.includes(primary)) {
    return {
      status: "pass",
      reason: `Primary language (${localeTags[0]}) aligns with ${countryCode}`,
    };
  }
  return {
    status: "fail",
    reason: `Language (${localeTags[0]}) does not match typical locales for ${countryCode} (${hint.langs.join("/")})`,
  };
}

function detectUaOs(ua = "") {
  if (!ua) return "";
  if (/Windows NT/i.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua)) return "macOS";
  if (/Android/i.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/CrOS/i.test(ua)) return "ChromeOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "";
}

function normalizeChPlatform(platform = "") {
  const p = String(platform).replace(/^"|"$/g, "").toLowerCase();
  if (p.includes("win")) return "Windows";
  if (p.includes("mac")) return "macOS";
  if (p.includes("android")) return "Android";
  if (p.includes("ios")) return "iOS";
  if (p.includes("chrome os") || p.includes("cros")) return "ChromeOS";
  if (p.includes("linux")) return "Linux";
  return "";
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return Array.isArray(v) ? v.join(", ") : String(v || "");
  }
  return "";
}

function isPrivateIpv4(addr) {
  const parts = String(addr).split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 127) return true;
  return false;
}

function makeDim(id, label, score, checks) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const status = clamped >= 85 ? "pass" : clamped >= 65 ? "warn" : "fail";
  return { id, label, score: clamped, grade: gradeFromScore(clamped), status, checks };
}

/**
 * Full 6-dimension browser fingerprint & environment consistency audit.
 * Matches and extends CreepJS, BrowserScan, Pixelscan & Rebrowser checks.
 */
export function auditBrowserSnapshot({
  snapshot = {},
  httpHeaders = null,
  egress = null,
  share = false,
  mode = "browser",
} = {}) {
  const allChecks = [];
  const issues = [];
  const recommendations = [];

  const pushCheck = (arr, item) => {
    arr.push(item);
    allChecks.push(item);
  };

  // ── Dimension 1: Network & Egress Alignment ───────────────────────
  const netChecks = [];
  let netScore = 100;

  if (snapshot.expectedTzOffsetMin != null && snapshot.dateTzOffsetMin != null) {
    const match = snapshot.expectedTzOffsetMin === snapshot.dateTzOffsetMin;
    pushCheck(netChecks, {
      id: "tz_offset_internal",
      label: "Intl vs Date Timezone Offset",
      status: match ? "pass" : "fail",
      detail: match
        ? `Consistent offset (${snapshot.dateTzOffsetMin}m for ${snapshot.timeZone || "local"})`
        : `Conflict: Intl (${snapshot.timeZone}) expects ${snapshot.expectedTzOffsetMin}m, Date reports ${snapshot.dateTzOffsetMin}m`,
    });
    if (!match) {
      netScore -= 35;
      issues.push("Intl timezone conflicts with Date.getTimezoneOffset().");
      recommendations.push("Synchronize both Intl timezone and OS/browser Date offset in the same profile.");
    }
  }

  if (egress) {
    const tzRes = timezoneRegionMatch(snapshot.timeZone, egress.timeZone, egress.countryCode);
    pushCheck(netChecks, { id: "browser_timezone", label: "Browser Timezone vs Egress", status: tzRes.status, detail: tzRes.reason });
    if (tzRes.status === "fail") {
      netScore -= 35;
      issues.push(tzRes.reason);
      recommendations.push(`Align browser timezone with ${egress.timeZone || egress.countryCode}.`);
    } else if (tzRes.status === "warn") {
      netScore -= 10;
      issues.push(tzRes.reason);
    }

    const langs = Array.isArray(snapshot.languages) && snapshot.languages.length
      ? snapshot.languages
      : snapshot.language ? [snapshot.language] : [];
    const locRes = localeMatch(langs, egress.countryCode);
    pushCheck(netChecks, { id: "browser_language", label: "Browser Language vs Egress", status: locRes.status, detail: locRes.reason });
    if (locRes.status === "fail") {
      netScore -= 25;
      issues.push(locRes.reason);
      recommendations.push(`Match navigator.languages to ${egress.countryCode} expectations.`);
    }
  } else {
    pushCheck(netChecks, {
      id: "egress_skipped",
      label: "Egress IP Comparison",
      status: "skip",
      detail: "Offline mode or egress lookup unavailable",
    });
  }

  const httpAcceptLang = getHeaderCaseInsensitive(httpHeaders, "accept-language");
  if (httpAcceptLang && snapshot.language) {
    const headerPrimary = primaryLangSubtag(parseAcceptLanguage(httpAcceptLang)[0] || "");
    const jsPrimary = primaryLangSubtag(snapshot.language);
    const match = !headerPrimary || !jsPrimary || headerPrimary === jsPrimary;
    pushCheck(netChecks, {
      id: "http_js_lang",
      label: "HTTP Accept-Language vs JS",
      status: match ? "pass" : "fail",
      detail: match
        ? `Aligned (${headerPrimary || jsPrimary})`
        : `Mismatch: HTTP Accept-Language=${headerPrimary}, navigator.language=${jsPrimary}`,
    });
    if (!match) {
      netScore -= 25;
      issues.push(`HTTP Accept-Language (${headerPrimary}) differs from navigator.language (${jsPrimary}).`);
    }
  }

  // TTS SpeechSynthesis voice locale consistency
  if (Array.isArray(snapshot.speechVoiceLangs) && snapshot.speechVoiceLangs.length > 0 && snapshot.language) {
    const declaredPrimary = primaryLangSubtag(snapshot.language);
    const voicePrimaries = new Set(snapshot.speechVoiceLangs.map((v) => primaryLangSubtag(v)).filter(Boolean));
    if (declaredPrimary && declaredPrimary !== "en" && !voicePrimaries.has(declaredPrimary)) {
      netScore -= 12;
      const sample = snapshot.speechVoiceLangs.slice(0, 5).join(", ");
      pushCheck(netChecks, {
        id: "speech_locale_alignment",
        label: "TTS Voice Locales vs Language",
        status: "warn",
        detail: `Declared language (${declaredPrimary}) not present in system speechSynthesis voices (${sample})`,
      });
      issues.push(`speechSynthesis voices (${sample}) do not include declared language "${declaredPrimary}".`);
    } else if (declaredPrimary) {
      pushCheck(netChecks, {
        id: "speech_locale_alignment",
        label: "TTS Voice Locales vs Language",
        status: "pass",
        detail: `speechSynthesis voices align with ${declaredPrimary} (${snapshot.speechVoiceLangs.length} voice locale(s))`,
      });
    }
  }

  // ── Dimension 2: Client Hints & HTTP Headers ──────────────────────
  const chChecks = [];
  let chScore = 100;
  const uaOs = detectUaOs(snapshot.userAgent);
  const chPlatformRaw =
    snapshot.userAgentDataHighEntropy?.platform ||
    snapshot.userAgentDataPlatform ||
    getHeaderCaseInsensitive(httpHeaders, "sec-ch-ua-platform");
  const chOs = normalizeChPlatform(chPlatformRaw);

  if (uaOs && chOs) {
    const match = uaOs === chOs;
    pushCheck(chChecks, {
      id: "ua_ch_os",
      label: "UA vs Client Hints OS",
      status: match ? "pass" : "fail",
      detail: match ? `Consistent OS (${uaOs})` : `Mismatch: User-Agent=${uaOs}, Client Hints=${chOs}`,
    });
    if (!match) {
      chScore -= 40;
      issues.push(`User-Agent OS (${uaOs}) conflicts with Client Hints platform (${chOs}).`);
      recommendations.push("Keep legacy User-Agent and Sec-CH-UA-Platform aligned with the profile OS.");
    }
  } else {
    pushCheck(chChecks, {
      id: "ua_ch_os",
      label: "UA vs Client Hints OS",
      status: "skip",
      detail: uaOs ? `UA OS: ${uaOs} (no Client Hints exposed)` : "Insufficient UA metadata",
    });
  }

  const httpUa = getHeaderCaseInsensitive(httpHeaders, "user-agent");
  if (httpUa && snapshot.userAgent) {
    const match = httpUa === snapshot.userAgent;
    pushCheck(chChecks, {
      id: "http_js_ua",
      label: "HTTP User-Agent vs JS",
      status: match ? "pass" : "fail",
      detail: match ? "Exact match" : "HTTP User-Agent header differs from navigator.userAgent",
    });
    if (!match) {
      chScore -= 35;
      issues.push("HTTP User-Agent header does not match navigator.userAgent.");
      recommendations.push("Apply User-Agent updates at the browser/profile layer instead of JS-only overrides.");
    }
  }

  const httpChPlatform = normalizeChPlatform(getHeaderCaseInsensitive(httpHeaders, "sec-ch-ua-platform"));
  const jsChPlatform = normalizeChPlatform(snapshot.userAgentDataHighEntropy?.platform || snapshot.userAgentDataPlatform);
  if (httpChPlatform && jsChPlatform) {
    const match = httpChPlatform === jsChPlatform;
    pushCheck(chChecks, {
      id: "http_js_ch_platform",
      label: "HTTP Sec-CH-UA-Platform vs JS",
      status: match ? "pass" : "fail",
      detail: match ? `Consistent (${httpChPlatform})` : `Mismatch: HTTP=${httpChPlatform}, JS=${jsChPlatform}`,
    });
    if (!match) {
      chScore -= 30;
      issues.push(`HTTP Sec-CH-UA-Platform (${httpChPlatform}) differs from navigator.userAgentData.platform (${jsChPlatform}).`);
    }
  }

  const heArch = String(snapshot.userAgentDataHighEntropy?.architecture || "").toLowerCase();
  if (heArch && snapshot.webglRenderer) {
    const appleGpuOnX86 = /apple\s*m\d/i.test(snapshot.webglRenderer) && heArch === "x86";
    if (appleGpuOnX86) {
      chScore -= 30;
      pushCheck(chChecks, {
        id: "arch_gpu_sanity",
        label: "High-Entropy Arch vs GPU",
        status: "fail",
        detail: `Apple Silicon WebGL renderer (${snapshot.webglRenderer}) conflicts with x86 architecture`,
      });
      issues.push("High-entropy architecture (x86) contradicts Apple Silicon WebGL renderer.");
    } else {
      pushCheck(chChecks, {
        id: "arch_gpu_sanity",
        label: "High-Entropy Arch vs GPU",
        status: "pass",
        detail: `architecture=${heArch}${snapshot.userAgentDataHighEntropy?.bitness ? ` (${snapshot.userAgentDataHighEntropy.bitness}-bit)` : ""}`,
      });
    }
  }

  // navigator.platform vs User-Agent OS cross-check
  if (uaOs && snapshot.platform) {
    const plat = String(snapshot.platform);
    const expectedOk =
      (uaOs === "Windows" && /^Win/i.test(plat)) ||
      (uaOs === "macOS" && /^Mac/i.test(plat)) ||
      (uaOs === "Linux" && /^Linux/i.test(plat)) ||
      (uaOs === "Android" && /Linux|Android/i.test(plat)) ||
      (uaOs === "iOS" && /iPhone|iPad|iPod|Mac/i.test(plat)) ||
      (uaOs === "ChromeOS" && /Linux|CrOS/i.test(plat));
    pushCheck(chChecks, {
      id: "ua_platform_prop",
      label: "UA OS vs navigator.platform",
      status: expectedOk ? "pass" : "fail",
      detail: expectedOk
        ? `Aligned (${uaOs} / ${plat})`
        : `Mismatch: User-Agent=${uaOs} vs navigator.platform="${plat}"`,
    });
    if (!expectedOk) {
      chScore -= 35;
      issues.push(`User-Agent OS (${uaOs}) conflicts with navigator.platform (${plat}).`);
      recommendations.push("Match navigator.platform to the User-Agent operating system at the browser profile layer.");
    }
  }

  // WebGL GPU renderer vs OS cross-layer hardware sanity check
  if (uaOs && snapshot.webglRenderer) {
    const r = String(snapshot.webglRenderer);
    const d3dOnNonWin = /direct3d|d3d11|d3d9/i.test(r) && uaOs !== "Windows";
    const appleGpuOnNonApple = /apple\s*(m\d|gpu)|angle\s*\(\s*apple/i.test(r) && uaOs !== "macOS" && uaOs !== "iOS";
    if (d3dOnNonWin) {
      chScore -= 35;
      pushCheck(chChecks, {
        id: "gpu_os_sanity",
        label: "WebGL GPU vs OS Sanity",
        status: "fail",
        detail: `Direct3D renderer (${r}) cannot appear natively on ${uaOs}`,
      });
      issues.push(`WebGL renderer (${r}) indicates Windows Direct3D while User-Agent reports ${uaOs}.`);
    } else if (appleGpuOnNonApple) {
      chScore -= 35;
      pushCheck(chChecks, {
        id: "gpu_os_sanity",
        label: "WebGL GPU vs OS Sanity",
        status: "fail",
        detail: `Apple GPU renderer (${r}) cannot appear natively on ${uaOs}`,
      });
      issues.push(`WebGL renderer (${r}) indicates Apple Silicon/GPU while User-Agent reports ${uaOs}.`);
    } else {
      pushCheck(chChecks, {
        id: "gpu_os_sanity",
        label: "WebGL GPU vs OS Sanity",
        status: "pass",
        detail: `GPU renderer aligns with ${uaOs}`,
      });
    }
  }

  // ── Dimension 3: Worker vs Window Parity ──────────────────────────
  const workerChecks = [];
  let workerScore = 100;
  const worker = snapshot.worker;
  if (!worker) {
    pushCheck(workerChecks, {
      id: "worker_parity",
      label: "Web Worker Parity",
      status: "skip",
      detail: snapshot.workerError ? `Skipped (${snapshot.workerError})` : "No worker snapshot provided",
    });
  } else {
    const diffs = [];
    const checkPair = (field, winVal, wrkVal) => {
      const a = Array.isArray(winVal) ? winVal.join(",") : String(winVal ?? "");
      const b = Array.isArray(wrkVal) ? wrkVal.join(",") : String(wrkVal ?? "");
      if (a && b && a !== b) {
        diffs.push(`${field}: window="${a}" vs worker="${b}"`);
      }
    };
    checkPair("userAgent", snapshot.userAgent, worker.userAgent);
    checkPair("platform", snapshot.platform, worker.platform);
    checkPair("language", snapshot.language, worker.language);
    checkPair("languages", snapshot.languages, worker.languages);
    checkPair("timeZone", snapshot.timeZone, worker.timeZone);
    checkPair("hardwareConcurrency", snapshot.hardwareConcurrency, worker.hardwareConcurrency);
    checkPair("deviceMemory", snapshot.deviceMemory, worker.deviceMemory);
    checkPair("userAgentData.platform", snapshot.userAgentDataPlatform, worker.userAgentDataPlatform);

    if (diffs.length === 0) {
      pushCheck(workerChecks, {
        id: "worker_parity",
        label: "Window vs Web Worker Parity",
        status: "pass",
        detail: "All 8 checked navigator & Intl fields match between Window and Dedicated Worker",
      });
    } else {
      workerScore -= Math.min(100, diffs.length * 30);
      pushCheck(workerChecks, {
        id: "worker_parity",
        label: "Window vs Web Worker Parity",
        status: "fail",
        detail: `WORKER_MISMATCH (${diffs.length}): ${diffs.join("; ")}`,
      });
      issues.push(`Window vs Worker mismatch detected: ${diffs.join("; ")}`);
      recommendations.push("Propagate profile settings consistently to both Window and Web Worker scopes.");
    }
  }

  // SharedWorker cross-thread parity (when available)
  if (snapshot.sharedWorker && typeof snapshot.sharedWorker === "object") {
    const sw = snapshot.sharedWorker;
    const swDiffs = [];
    const checkSwPair = (field, winVal, swVal) => {
      const a = Array.isArray(winVal) ? winVal.join(",") : String(winVal ?? "");
      const b = Array.isArray(swVal) ? swVal.join(",") : String(swVal ?? "");
      if (a && b && a !== b) {
        swDiffs.push(`${field}: window="${a}" vs sharedWorker="${b}"`);
      }
    };
    checkSwPair("userAgent", snapshot.userAgent, sw.userAgent);
    checkSwPair("platform", snapshot.platform, sw.platform);
    checkSwPair("language", snapshot.language, sw.language);
    checkSwPair("languages", snapshot.languages, sw.languages);
    checkSwPair("timeZone", snapshot.timeZone, sw.timeZone);
    checkSwPair("hardwareConcurrency", snapshot.hardwareConcurrency, sw.hardwareConcurrency);
    checkSwPair("deviceMemory", snapshot.deviceMemory, sw.deviceMemory);
    checkSwPair("userAgentData.platform", snapshot.userAgentDataPlatform, sw.userAgentDataPlatform);

    if (swDiffs.length === 0) {
      pushCheck(workerChecks, {
        id: "shared_worker_parity",
        label: "Window vs SharedWorker Parity",
        status: "pass",
        detail: "All 8 checked navigator & Intl fields match between Window and SharedWorker",
      });
    } else {
      workerScore -= Math.min(100, swDiffs.length * 30);
      pushCheck(workerChecks, {
        id: "shared_worker_parity",
        label: "Window vs SharedWorker Parity",
        status: "fail",
        detail: `SHARED_WORKER_MISMATCH (${swDiffs.length}): ${swDiffs.join("; ")}`,
      });
      issues.push(`Window vs SharedWorker mismatch detected: ${swDiffs.join("; ")}`);
      recommendations.push("Apply the same navigator and Intl overrides inside SharedWorker contexts.");
    }
  }

  // ── Dimension 4: Lie Detection (CreepJS-style) ────────────────────
  const lieChecks = [];
  let lieScore = 100;
  const lies = Array.isArray(snapshot.lies) ? [...snapshot.lies] : [];
  if (snapshot.canvasNoiseDetected && !lies.some((l) => l.id === "canvas_noise_injection")) {
    lies.push({ id: "canvas_noise_injection", detail: "Identical consecutive canvas renders produced different hashes" });
  }
  if (snapshot.toStringTampered && !lies.some((l) => l.id === "function_tostring_tampered")) {
    lies.push({ id: "function_tostring_tampered", detail: "Function.prototype.toString does not report native code" });
  }
  if (snapshot.expectedTzOffsetMin != null && snapshot.dateTzOffsetMin != null && snapshot.expectedTzOffsetMin !== snapshot.dateTzOffsetMin) {
    if (!lies.some((l) => l.id === "tz_offset_lie")) {
      lies.push({ id: "tz_offset_lie", detail: "Intl timezone conflicts with Date.getTimezoneOffset()" });
    }
  }
  const lieCount = lies.length;
  if (lieCount === 0) {
    pushCheck(lieChecks, {
      id: "lie_count",
      label: "API Integrity (lieCount)",
      status: "pass",
      detail: "lieCount=0 (no descriptor, toString, or canvas noise anomalies detected)",
    });
  } else {
    lieScore -= Math.min(100, lieCount * 35);
    pushCheck(lieChecks, {
      id: "lie_count",
      label: "API Integrity (lieCount)",
      status: "fail",
      detail: `lieCount=${lieCount}: ${lies.map((l) => l.id).join(", ")}`,
    });
    for (const lie of lies) {
      issues.push(`Lie detected [${lie.id}]: ${lie.detail}`);
    }
    recommendations.push("Avoid crude main-thread JS monkey-patching; configure native browser profile flags instead.");
  }

  // ── Dimension 5: Automation & CDP Leaks ───────────────────────────
  const autoChecks = [];
  let autoScore = 100;

  const webdriverExposed = Boolean(snapshot.webdriver);
  pushCheck(autoChecks, {
    id: "webdriver",
    label: "navigator.webdriver",
    status: webdriverExposed ? "fail" : "pass",
    detail: webdriverExposed ? "navigator.webdriver is true" : "false / undefined",
  });
  if (webdriverExposed) {
    autoScore -= 35;
    issues.push("Automation flag navigator.webdriver is exposed as true.");
  }

  const globals = Array.isArray(snapshot.automationGlobals) ? snapshot.automationGlobals : [];
  if (globals.length > 0) {
    autoScore -= 30;
    pushCheck(autoChecks, {
      id: "automation_globals",
      label: "Injected Automation Globals",
      status: "fail",
      detail: `Detected: ${globals.join(", ")}`,
    });
    issues.push(`Automation globals detected in page context: ${globals.join(", ")}`);
  } else {
    pushCheck(autoChecks, {
      id: "automation_globals",
      label: "Injected Automation Globals",
      status: "pass",
      detail: "None detected",
    });
  }

  if (mode === "cdp") {
    pushCheck(autoChecks, {
      id: "cdp_runtime_enable",
      label: "CDP Runtime.enable Probe",
      status: "skip",
      detail: "Skipped in active CDP audit mode to prevent self-measurement false positive",
    });
  } else if (snapshot.cdpRuntimeEnableDetected === true) {
    autoScore -= 40;
    pushCheck(autoChecks, {
      id: "cdp_runtime_enable",
      label: "CDP Runtime.enable Probe",
      status: "fail",
      detail: "Error.stack getter triggered by console.debug — active CDP Runtime session suspected",
    });
    issues.push("CDP Runtime.enable side-effect detected during page load.");
    recommendations.push("Use a standard user profile or CDP-safe runtime mode when auditing automation leaks.");
  } else if (snapshot.cdpRuntimeEnableDetected === false) {
    pushCheck(autoChecks, {
      id: "cdp_runtime_enable",
      label: "CDP Runtime.enable Probe",
      status: "pass",
      detail: "No Runtime.enable console side-effect observed",
    });
  }

  const zeroOuter = snapshot.outerWidth === 0 || snapshot.outerHeight === 0;
  if (snapshot.outerWidth != null && snapshot.outerHeight != null) {
    pushCheck(autoChecks, {
      id: "window_dims",
      label: "Window Dimensions",
      status: zeroOuter ? "warn" : "pass",
      detail: zeroOuter
        ? `Suspicious outer window (${snapshot.outerWidth}x${snapshot.outerHeight})`
        : `inner ${snapshot.innerWidth}x${snapshot.innerHeight}, outer ${snapshot.outerWidth}x${snapshot.outerHeight}`,
    });
    if (zeroOuter) {
      autoScore -= 15;
      issues.push("Browser outerWidth/outerHeight is 0 (common headless artifact).");
    }
  }

  if (snapshot.webglRenderer) {
    const softwareGl = /swiftshader|llvmpipe|software/i.test(snapshot.webglRenderer);
    pushCheck(autoChecks, {
      id: "webgl",
      label: "WebGL Renderer",
      status: softwareGl ? "warn" : "pass",
      detail: softwareGl ? `Software renderer: ${snapshot.webglRenderer}` : snapshot.webglRenderer,
    });
    if (softwareGl) {
      autoScore -= 15;
      issues.push("Software WebGL renderer detected (SwiftShader / llvmpipe).");
    }
  }

  if (snapshot.screenWidth > 0 && snapshot.screenHeight > 0) {
    const badAvailH = snapshot.availHeight > 0 && snapshot.availHeight > snapshot.screenHeight;
    const badAvailW = snapshot.availWidth > 0 && snapshot.availWidth > snapshot.screenWidth;
    const badInnerW = snapshot.innerWidth > 0 && snapshot.innerWidth > snapshot.screenWidth + 64;
    if (badAvailH || badAvailW || badInnerW) {
      autoScore -= 15;
      pushCheck(autoChecks, {
        id: "screen_geometry",
        label: "Screen & Viewport Geometry",
        status: "warn",
        detail: `Anomalous geometry: screen=${snapshot.screenWidth}x${snapshot.screenHeight}, avail=${snapshot.availWidth || "?"}x${snapshot.availHeight || "?"}, inner=${snapshot.innerWidth}x${snapshot.innerHeight}`,
      });
      issues.push("Screen/viewport geometry is inconsistent (avail exceeds screen or inner exceeds screen).");
    } else {
      pushCheck(autoChecks, {
        id: "screen_geometry",
        label: "Screen & Viewport Geometry",
        status: "pass",
        detail: `${snapshot.screenWidth}x${snapshot.screenHeight}${snapshot.availHeight ? ` (avail ${snapshot.availWidth}x${snapshot.availHeight})` : ""}`,
      });
    }
  }

  // ── Dimension 6: WebRTC ICE Exposure ──────────────────────────────
  const rtcChecks = [];
  let rtcScore = 100;
  const candidates = Array.isArray(snapshot.webrtcCandidates) ? snapshot.webrtcCandidates : [];
  if (snapshot.webrtcSupported === false) {
    pushCheck(rtcChecks, { id: "webrtc", label: "WebRTC ICE Exposure", status: "skip", detail: "WebRTC unavailable" });
  } else if (candidates.length === 0) {
    pushCheck(rtcChecks, { id: "webrtc", label: "WebRTC ICE Exposure", status: "pass", detail: "No raw IP candidates leaked" });
  } else {
    const rawLan = candidates.filter((c) => c.type === "host" && isPrivateIpv4(c.address));
    const srflx = candidates.filter((c) => c.type === "srflx");
    const mismatchedSrflx = egress
      ? srflx.filter((c) => c.address && c.address !== egress.ip)
      : [];

    if (mismatchedSrflx.length > 0) {
      rtcScore -= 50;
      const shown = mismatchedSrflx.map((c) => (share ? maskIp(c.address) : c.address)).join(", ");
      pushCheck(rtcChecks, {
        id: "webrtc_srflx_leak",
        label: "WebRTC Public IP (srflx)",
        status: "fail",
        detail: `Leak: srflx (${shown}) differs from HTTP egress IP`,
      });
      issues.push(`WebRTC srflx candidate exposes a different IP (${shown}) than HTTP egress.`);
      recommendations.push("Configure WebRTC IP handling policy (e.g. disable_non_proxied_udp) so UDP matches egress.");
    }
    if (rawLan.length > 0) {
      rtcScore -= 25;
      const shownLan = rawLan.map((c) => (share ? maskIp(c.address) : c.address)).join(", ");
      pushCheck(rtcChecks, {
        id: "webrtc_lan_leak",
        label: "WebRTC Local IP (host)",
        status: "warn",
        detail: `Raw LAN IPv4 exposed without mDNS obfuscation: ${shownLan}`,
      });
      issues.push(`WebRTC host candidate exposes unmasked LAN IPv4 (${shownLan}).`);
    }
    if (mismatchedSrflx.length === 0 && rawLan.length === 0) {
      pushCheck(rtcChecks, {
        id: "webrtc",
        label: "WebRTC ICE Exposure",
        status: "pass",
        detail: `Only obfuscated or aligned candidates (${candidates.length})`,
      });
    }
  }

  const dimensions = [
    makeDim("network_egress", "Network & Egress Alignment", netScore, netChecks),
    makeDim("client_hints_headers", "Client Hints & HTTP Headers", chScore, chChecks),
    makeDim("worker_parity", "Worker vs Window Parity", workerScore, workerChecks),
    makeDim("lie_detection", "API Integrity (lieCount)", lieScore, lieChecks),
    makeDim("automation_cdp", "Automation & CDP Leaks", autoScore, autoChecks),
    makeDim("webrtc", "WebRTC ICE Exposure", rtcScore, rtcChecks),
  ];

  // Weighted total score across all 6 dimensions
  let weighted = 0;
  let totalWeight = 0;
  for (const d of dimensions) {
    const w = DIMENSION_WEIGHTS[d.id] || 0;
    weighted += d.score * w;
    totalWeight += w;
  }
  const score = Math.max(0, Math.min(100, Math.round(totalWeight > 0 ? weighted / totalWeight : 100)));

  return {
    score,
    grade: gradeFromScore(score),
    lieCount,
    dimensions,
    checks: allChecks,
    issues,
    recommendations,
    snapshot: {
      ...snapshot,
      webrtcCandidates: share
        ? candidates.map((c) => ({ ...c, address: c.address.endsWith(".local") ? c.address : maskIp(c.address) }))
        : candidates,
    },
    egress: egress ? { ...egress, ip: share ? maskIp(egress.ip) : egress.ip } : null,
  };
}

export function compareProfiles(profileA = {}, profileB = {}) {
  const fields = [
    "userAgent",
    "userAgentDataPlatform",
    "platform",
    "language",
    "timeZone",
    "hardwareConcurrency",
    "deviceMemory",
    "screenWidth",
    "screenHeight",
    "availWidth",
    "availHeight",
    "colorDepth",
    "devicePixelRatio",
    "webglVendor",
    "webglRenderer",
    "canvasHash",
  ];
  const matchedFields = [];
  const differences = [];

  for (const field of fields) {
    const a = profileA[field] ?? "";
    const b = profileB[field] ?? "";
    if (String(a) === String(b)) {
      if (String(a) !== "") matchedFields.push(field);
    } else {
      differences.push({ field, profileA: a, profileB: b });
    }
  }

  const totalCompared = matchedFields.length + differences.length;
  const similarityPct = totalCompared > 0 ? Math.round((matchedFields.length / totalCompared) * 100) : 100;

  return {
    identical: differences.length === 0,
    matchedCount: matchedFields.length,
    diffCount: differences.length,
    similarityPct,
    matchedFields,
    differences,
  };
}

// ── Backward-compatible v0.1 APIs ──────────────────────────────────

export function analyzeEnvironmentConsistency({ localEnv, egress = null, share = false }) {
  const checks = [];
  const issues = [];
  const recommendations = [];
  let score = 100;

  if (!egress) {
    checks.push({ id: "egress", label: "Egress IP Check", status: "skip", detail: "Offline mode or egress lookup skipped" });
  } else {
    const shownIp = share ? maskIp(egress.ip) : egress.ip;
    checks.push({
      id: "egress",
      label: "Egress IP",
      status: "pass",
      detail: `${shownIp} (${[egress.countryCode, egress.city].filter(Boolean).join(" / ") || "Unknown"})`,
    });

    const tzResult = timezoneRegionMatch(localEnv.timeZone, egress.timeZone, egress.countryCode);
    checks.push({ id: "timezone", label: "Timezone Alignment", status: tzResult.status, detail: tzResult.reason });
    if (tzResult.status === "fail") {
      score -= 35;
      issues.push(tzResult.reason);
      recommendations.push(`Align system/browser timezone with ${egress.timeZone || egress.countryCode} inside an isolated profile.`);
    } else if (tzResult.status === "warn") {
      score -= 10;
      issues.push(tzResult.reason);
    }

    const localeResult = localeMatch([localEnv.primaryLocale], egress.countryCode);
    checks.push({ id: "locale", label: "Locale Alignment", status: localeResult.status, detail: localeResult.reason });
    if (localeResult.status === "fail") {
      score -= 25;
      issues.push(localeResult.reason);
      recommendations.push(`Set browser Accept-Language and preferred UI language to match ${egress.countryCode}.`);
    }
  }

  checks.push({
    id: "proxy_env",
    label: "Proxy Environment Variables",
    status: localEnv.hasProxyEnv ? "info" : "pass",
    detail: localEnv.hasProxyEnv
      ? `Detected: ${Object.keys(localEnv.proxyEnv).join(", ")} (credentials redacted)`
      : "No HTTP_PROXY / HTTPS_PROXY / ALL_PROXY variables set",
  });

  if (localEnv.hasProxyEnv && !egress) {
    recommendations.push("Proxy variables are set; run without --offline to verify effective egress timezone alignment.");
  }

  score = Math.max(0, Math.min(100, score));
  const grade = egress ? gradeFromScore(score) : "N/A";

  return {
    score,
    grade,
    checks,
    issues,
    recommendations,
    localEnv,
    egress: egress ? { ...egress, ip: share ? maskIp(egress.ip) : egress.ip } : null,
  };
}

export function analyzeCdpAudit({ snapshot, egress = null, share = false }) {
  return auditBrowserSnapshot({ snapshot, egress, share, mode: "cdp" });
}

export function analyzeHeaders({
  userAgent = "",
  acceptLanguage = "",
  secChUaPlatform = "",
  timeZone = "",
  countryCode = "",
}) {
  const checks = [];
  const issues = [];
  const recommendations = [];
  let score = 100;
  const upperCountry = String(countryCode || "").trim().toUpperCase();

  const uaOs = detectUaOs(userAgent);
  const chOs = normalizeChPlatform(secChUaPlatform);
  if (uaOs && chOs) {
    const match = uaOs === chOs;
    checks.push({
      id: "ua_ch",
      label: "User-Agent vs Sec-CH-UA-Platform",
      status: match ? "pass" : "fail",
      detail: match ? `Consistent OS (${uaOs})` : `Mismatch: User-Agent reports ${uaOs}, Sec-CH-UA-Platform reports ${chOs}`,
    });
    if (!match) {
      score -= 35;
      issues.push(`Header mismatch: User-Agent (${uaOs}) vs Sec-CH-UA-Platform (${chOs}).`);
      recommendations.push("Generate Sec-CH-UA-Platform from the same profile as User-Agent.");
    }
  }

  const langTags = parseAcceptLanguage(acceptLanguage);
  if (langTags.length && upperCountry) {
    const locResult = localeMatch(langTags, upperCountry);
    checks.push({ id: "accept_language", label: "Accept-Language vs Country", status: locResult.status, detail: locResult.reason });
    if (locResult.status === "fail") {
      score -= 30;
      issues.push(locResult.reason);
      recommendations.push(`Update Accept-Language primary tag to match ${upperCountry}.`);
    }
  } else if (langTags.length) {
    checks.push({ id: "accept_language", label: "Accept-Language", status: "info", detail: langTags.join(", ") });
  }

  if (timeZone && upperCountry) {
    const tzResult = timezoneRegionMatch(timeZone, "", upperCountry);
    checks.push({
      id: "timezone_country",
      label: "Timezone vs Country",
      status: tzResult.status === "warn" ? "pass" : tzResult.status,
      detail: tzResult.status === "warn" ? `Timezone (${timeZone}) matches region for ${upperCountry}` : tzResult.reason,
    });
    if (tzResult.status === "fail") {
      score -= 30;
      issues.push(tzResult.reason);
      recommendations.push(`Align timezone with country ${upperCountry}.`);
    }
  }

  score = Math.max(0, Math.min(100, score));
  return { score, grade: gradeFromScore(score), checks, issues, recommendations };
}
