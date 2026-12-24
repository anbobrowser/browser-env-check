import os from "node:os";

// Common mapping of ISO 3166-1 alpha-2 country codes to primary language tags
// and representative timezone prefixes (used for consistency hints, not hard blocks).
export const COUNTRY_LOCALE_HINTS = {
  US: { langs: ["en"], tzPrefixes: ["America/", "Pacific/Honolulu", "US/"] },
  CA: { langs: ["en", "fr"], tzPrefixes: ["America/", "Canada/"] },
  GB: { langs: ["en"], tzPrefixes: ["Europe/London", "Europe/Belfast"] },
  AU: { langs: ["en"], tzPrefixes: ["Australia/"] },
  NZ: { langs: ["en", "mi"], tzPrefixes: ["Pacific/Auckland", "Pacific/Chatham"] },
  IE: { langs: ["en", "ga"], tzPrefixes: ["Europe/Dublin"] },
  SG: { langs: ["en", "zh", "ms", "ta"], tzPrefixes: ["Asia/Singapore"] },
  JP: { langs: ["ja"], tzPrefixes: ["Asia/Tokyo"] },
  KR: { langs: ["ko"], tzPrefixes: ["Asia/Seoul"] },
  DE: { langs: ["de"], tzPrefixes: ["Europe/Berlin", "Europe/Busingen"] },
  FR: { langs: ["fr"], tzPrefixes: ["Europe/Paris"] },
  NL: { langs: ["nl"], tzPrefixes: ["Europe/Amsterdam"] },
  ES: { langs: ["es", "ca", "eu", "gl"], tzPrefixes: ["Europe/Madrid", "Atlantic/Canary"] },
  IT: { langs: ["it"], tzPrefixes: ["Europe/Rome"] },
  PT: { langs: ["pt"], tzPrefixes: ["Europe/Lisbon", "Atlantic/Azores", "Atlantic/Madeira"] },
  BR: { langs: ["pt"], tzPrefixes: ["America/"] },
  MX: { langs: ["es"], tzPrefixes: ["America/"] },
  SE: { langs: ["sv"], tzPrefixes: ["Europe/Stockholm"] },
  NO: { langs: ["nb", "nn", "no"], tzPrefixes: ["Europe/Oslo"] },
  CH: { langs: ["de", "fr", "it", "rm"], tzPrefixes: ["Europe/Zurich"] },
  AT: { langs: ["de"], tzPrefixes: ["Europe/Vienna"] },
  PL: { langs: ["pl"], tzPrefixes: ["Europe/Warsaw"] },
  IN: { langs: ["en", "hi"], tzPrefixes: ["Asia/Kolkata", "Asia/Calcutta"] },
  MY: { langs: ["ms", "en", "zh"], tzPrefixes: ["Asia/Kuala_Lumpur", "Asia/Kuching"] },
  TH: { langs: ["th"], tzPrefixes: ["Asia/Bangkok"] },
  VN: { langs: ["vi"], tzPrefixes: ["Asia/Ho_Chi_Minh", "Asia/Saigon"] },
  ID: { langs: ["id"], tzPrefixes: ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"] },
  PH: { langs: ["en", "tl", "fil"], tzPrefixes: ["Asia/Manila"] },
  TW: { langs: ["zh"], tzPrefixes: ["Asia/Taipei"] },
  HK: { langs: ["zh", "en"], tzPrefixes: ["Asia/Hong_Kong"] },
  CN: { langs: ["zh"], tzPrefixes: ["Asia/Shanghai", "Asia/Urumqi", "Asia/Chongqing"] },
  AE: { langs: ["ar", "en"], tzPrefixes: ["Asia/Dubai"] },
  TR: { langs: ["tr"], tzPrefixes: ["Europe/Istanbul"] },
  IL: { langs: ["he", "ar", "en"], tzPrefixes: ["Asia/Jerusalem"] },
};

export function maskIp(ip) {
  if (!ip || typeof ip !== "string") return "";
  const trimmed = ip.trim();
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    return `${parts.slice(0, 2).join(":")}:*:*`;
  }
  const octets = trimmed.split(".");
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.*.*`;
  }
  return trimmed;
}

export function redactProxyUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw.replace(/\/\/([^/@\s]+)@/g, (_, creds) => {
    const idx = creds.indexOf(":");
    if (idx === -1) return "//***@";
    return `//${creds.slice(0, idx)}:***@`;
  });
}

export function parseAcceptLanguage(header) {
  if (!header || typeof header !== "string") return [];
  return header
    .split(",")
    .map((entry) => entry.trim().split(";")[0]?.trim())
    .filter(Boolean)
    .map((tag) => tag.replace(/_/g, "-"));
}

export function primaryLangSubtag(tag) {
  if (!tag || typeof tag !== "string") return "";
  return tag.trim().toLowerCase().replace(/_/g, "-").split(/[-.]/)[0] || "";
}

export function getTimezoneOffsetString(timeZone, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    if (tzPart) return tzPart.replace("GMT", "UTC");
  } catch {
    // Fallback below
  }
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const h = String(Math.floor(abs / 60)).padStart(2, "0");
  const m = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${h}:${m}`;
}

export function collectLocalEnv(env = process.env) {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  const timeZone = resolved.timeZone || "UTC";
  const intlLocale = resolved.locale || "en-US";
  const envLangRaw = env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
  const envLang = envLangRaw ? envLangRaw.split(".")[0].replace(/_/g, "-") : "";

  const proxyKeys = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"];
  const proxyEnv = {};
  for (const k of proxyKeys) {
    if (env[k]) proxyEnv[k] = redactProxyUrl(env[k]);
  }

  return {
    os: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    nodeVersion: process.version,
    timeZone,
    utcOffset: getTimezoneOffsetString(timeZone),
    intlLocale,
    envLocale: envLang || null,
    primaryLocale: envLang || intlLocale,
    proxyEnv,
    hasProxyEnv: Object.keys(proxyEnv).length > 0,
  };
}
