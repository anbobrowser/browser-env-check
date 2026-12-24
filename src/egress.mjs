const DEFAULT_ENDPOINTS = [
  "https://ipwho.is/",
  "https://ipapi.co/json/",
  "https://ipinfo.io/json",
];

function normalizeEgressPayload(data, source) {
  if (!data || typeof data !== "object") return null;
  if (data.success === false) return null;

  const ip = data.ip || data.query || "";
  if (!ip) return null;

  const countryCode = String(data.country_code || data.countryCode || (typeof data.country === "string" && data.country.length === 2 ? data.country : "") || "").toUpperCase();
  const country = data.country_name || (typeof data.country === "string" && data.country.length > 2 ? data.country : countryCode);
  const city = data.city || "";
  const region = data.region || data.regionName || "";
  const timeZone =
    typeof data.timezone === "string"
      ? data.timezone
      : data.timezone?.id || data.time_zone?.id || "";
  const asn =
    data.connection?.asn ||
    data.asn ||
    (typeof data.org === "string" && data.org.startsWith("AS") ? data.org.split(" ")[0] : "");
  const isp =
    data.connection?.isp ||
    data.connection?.org ||
    data.org ||
    data.isp ||
    "";

  return {
    ip,
    countryCode,
    country,
    region,
    city,
    timeZone,
    asn: asn ? String(asn) : "",
    isp: isp ? String(isp) : "",
    source,
  };
}

export async function fetchEgressInfo({ endpoint = "", timeoutMs = 6000 } = {}) {
  const candidates = endpoint ? [endpoint] : DEFAULT_ENDPOINTS;
  let lastError = null;

  for (const url of candidates) {
    try {
      const resp = await fetch(url, {
        headers: {
          "User-Agent": "browser-env-check/0.1.0",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        lastError = new Error(`HTTP ${resp.status} from ${url}`);
        continue;
      }
      const json = await resp.json();
      const parsed = normalizeEgressPayload(json, url);
      if (parsed) return parsed;
      lastError = new Error(`Unrecognized IP payload from ${url}`);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("Failed to determine egress IP metadata");
}
