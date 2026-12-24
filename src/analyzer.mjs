import {
  COUNTRY_LOCALE_HINTS,
  maskIp,
  parseAcceptLanguage,
  primaryLangSubtag,
} from "./local-env.mjs";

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
  const p = String(platform).toLowerCase();
  if (p.includes("win")) return "Windows";
  if (p.includes("mac")) return "macOS";
  if (p.includes("android")) return "Android";
  if (p.includes("ios")) return "iOS";
  if (p.includes("chrome os") || p.includes("cros")) return "ChromeOS";
  if (p.includes("linux")) return "Linux";
  return "";
}

export function analyzeEnvironmentConsistency({ localEnv, egress = null, share = false }) {
  const checks = [];
  const issues = [];
  const recommendations = [];
  let score = 100;

  if (!egress) {
    checks.push({
      id: "egress",
      label: "Egress IP Check",
      status: "skip",
      detail: "Offline mode or egress lookup skipped",
    });
  } else {
    const shownIp = share ? maskIp(egress.ip) : egress.ip;
    checks.push({
      id: "egress",
      label: "Egress IP",
      status: "pass",
      detail: `${shownIp} (${[egress.countryCode, egress.city].filter(Boolean).join(" / ") || "Unknown"})`,
    });

    const tzResult = timezoneRegionMatch(localEnv.timeZone, egress.timeZone, egress.countryCode);
    checks.push({
      id: "timezone",
      label: "Timezone Alignment",
      status: tzResult.status,
      detail: tzResult.reason,
    });
    if (tzResult.status === "fail") {
      score -= 35;
      issues.push(tzResult.reason);
      recommendations.push(`Align system/browser timezone with ${egress.timeZone || egress.countryCode} inside an isolated profile.`);
    } else if (tzResult.status === "warn") {
      score -= 10;
      issues.push(tzResult.reason);
    }

    const localeResult = localeMatch([localEnv.primaryLocale], egress.countryCode);
    checks.push({
      id: "locale",
      label: "Locale Alignment",
      status: localeResult.status,
      detail: localeResult.reason,
    });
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
    egress: egress
      ? {
          ...egress,
          ip: share ? maskIp(egress.ip) : egress.ip,
        }
      : null,
  };
}

export function analyzeCdpAudit({ snapshot, egress = null, share = false }) {
  const checks = [];
  const issues = [];
  const recommendations = [];
  let score = 100;

  // 1. navigator.webdriver
  const webdriverExposed = Boolean(snapshot.webdriver);
  checks.push({
    id: "webdriver",
    label: "Automation Flag (navigator.webdriver)",
    status: webdriverExposed ? "fail" : "pass",
    detail: webdriverExposed ? "navigator.webdriver is true" : "navigator.webdriver is false/undefined",
  });
  if (webdriverExposed) {
    score -= 30;
    issues.push("Automation flag navigator.webdriver is exposed as true.");
    recommendations.push("Review browser launch flags or use a standard isolated browser profile for manual sessions.");
  }

  // 2. UA vs Client Hints platform consistency
  const uaOs = detectUaOs(snapshot.userAgent);
  const chOs = normalizeChPlatform(snapshot.userAgentDataPlatform);
  if (uaOs && chOs) {
    const match = uaOs === chOs;
    checks.push({
      id: "ua_ch",
      label: "UA vs Client Hints OS",
      status: match ? "pass" : "fail",
      detail: match
        ? `Consistent OS (${uaOs})`
        : `Mismatch: User-Agent reports ${uaOs}, Client Hints reports ${chOs}`,
    });
    if (!match) {
      score -= 25;
      issues.push(`User-Agent (${uaOs}) conflicts with Client Hints platform (${chOs}).`);
      recommendations.push("Keep User-Agent and Sec-CH-UA-Platform aligned with the actual browser profile.");
    }
  } else {
    checks.push({
      id: "ua_ch",
      label: "UA vs Client Hints OS",
      status: "skip",
      detail: uaOs ? `UA OS: ${uaOs} (no Client Hints platform exposed)` : "Insufficient UA metadata",
    });
  }

  // 3. Headless zero outer window heuristic
  const zeroOuter = snapshot.outerWidth === 0 || snapshot.outerHeight === 0;
  checks.push({
    id: "window_dims",
    label: "Window Dimensions",
    status: zeroOuter ? "warn" : "pass",
    detail: zeroOuter
      ? `Suspicious outer window dimensions (${snapshot.outerWidth}x${snapshot.outerHeight})`
      : `inner ${snapshot.innerWidth}x${snapshot.innerHeight}, outer ${snapshot.outerWidth}x${snapshot.outerHeight}`,
  });
  if (zeroOuter) {
    score -= 10;
    issues.push("Browser outerWidth/outerHeight is 0 (common headless artifact).");
  }

  // 4. Timezone & language alignment against egress (if provided)
  if (egress) {
    const tzResult = timezoneRegionMatch(snapshot.timeZone, egress.timeZone, egress.countryCode);
    checks.push({
      id: "browser_timezone",
      label: "Browser Timezone vs Egress",
      status: tzResult.status,
      detail: tzResult.reason,
    });
    if (tzResult.status === "fail") {
      score -= 25;
      issues.push(tzResult.reason);
      recommendations.push(`Align browser Intl timezone with ${egress.timeZone || egress.countryCode}.`);
    } else if (tzResult.status === "warn") {
      score -= 8;
      issues.push(tzResult.reason);
    }

    const langs = Array.isArray(snapshot.languages) && snapshot.languages.length
      ? snapshot.languages
      : snapshot.language
        ? [snapshot.language]
        : [];
    const locResult = localeMatch(langs, egress.countryCode);
    checks.push({
      id: "browser_language",
      label: "Browser Language vs Egress",
      status: locResult.status,
      detail: locResult.reason,
    });
    if (locResult.status === "fail") {
      score -= 15;
      issues.push(locResult.reason);
      recommendations.push(`Match navigator.languages to ${egress.countryCode} locale expectations.`);
    }
  } else {
    checks.push({
      id: "browser_timezone",
      label: "Browser Timezone",
      status: "info",
      detail: snapshot.timeZone || "unknown",
    });
    checks.push({
      id: "browser_language",
      label: "Browser Languages",
      status: "info",
      detail: (snapshot.languages || [snapshot.language]).filter(Boolean).join(", ") || "unknown",
    });
  }

  // 5. WebGL info presence (informational)
  if (snapshot.webglRenderer) {
    const softwareGl = /swiftshader|llvmpipe|software/i.test(snapshot.webglRenderer);
    checks.push({
      id: "webgl",
      label: "WebGL Renderer",
      status: softwareGl ? "warn" : "pass",
      detail: softwareGl
        ? `Software renderer detected: ${snapshot.webglRenderer}`
        : snapshot.webglRenderer,
    });
    if (softwareGl) {
      score -= 10;
      issues.push("Software WebGL renderer detected (SwiftShader / llvmpipe).");
    }
  }

  score = Math.max(0, Math.min(100, score));
  return {
    score,
    grade: gradeFromScore(score),
    checks,
    issues,
    recommendations,
    snapshot,
    egress: egress
      ? {
          ...egress,
          ip: share ? maskIp(egress.ip) : egress.ip,
        }
      : null,
  };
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
      detail: match
        ? `Consistent OS (${uaOs})`
        : `Mismatch: User-Agent reports ${uaOs}, Sec-CH-UA-Platform reports ${chOs}`,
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
    checks.push({
      id: "accept_language",
      label: "Accept-Language vs Country",
      status: locResult.status,
      detail: locResult.reason,
    });
    if (locResult.status === "fail") {
      score -= 30;
      issues.push(locResult.reason);
      recommendations.push(`Update Accept-Language primary tag to match ${upperCountry}.`);
    }
  } else if (langTags.length) {
    checks.push({
      id: "accept_language",
      label: "Accept-Language",
      status: "info",
      detail: langTags.join(", "),
    });
  }

  if (timeZone && upperCountry) {
    const tzResult = timezoneRegionMatch(timeZone, "", upperCountry);
    checks.push({
      id: "timezone_country",
      label: "Timezone vs Country",
      status: tzResult.status === "warn" ? "pass" : tzResult.status,
      detail: tzResult.status === "warn"
        ? `Timezone (${timeZone}) matches region for ${upperCountry}`
        : tzResult.reason,
    });
    if (tzResult.status === "fail") {
      score -= 30;
      issues.push(tzResult.reason);
      recommendations.push(`Align timezone with country ${upperCountry}.`);
    }
  }

  score = Math.max(0, Math.min(100, score));
  return {
    score,
    grade: gradeFromScore(score),
    checks,
    issues,
    recommendations,
  };
}
