import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { renderHtmlReport } from "./server.mjs";

const require = createRequire(import.meta.url);
const PKG_VERSION = require("../package.json").version;

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN = 28;
const CONTENT_W = PAGE_W - MARGIN * 2;

const COLORS = {
  brandDark: [0.059, 0.09, 0.165], // #0F172A
  brandBlue: [0.035, 0.345, 0.851], // #0958D9
  pageBg: [0.965, 0.976, 0.988], // #F6F9FC
  cardBg: [1, 1, 1],
  cardBorder: [0.863, 0.894, 0.933], // #DCE4EE
  rowAlt: [0.953, 0.965, 0.98], // #F3F6FA
  textDark: [0.059, 0.09, 0.165], // #0F172A
  textBody: [0.2, 0.255, 0.333], // #334155
  textMuted: [0.392, 0.455, 0.545], // #64748B
  white: [1, 1, 1],
  green: [0.02, 0.588, 0.412], // #059669
  greenBg: [0.925, 0.992, 0.961], // #ECFDF5
  greenText: [0.016, 0.471, 0.341], // #047857
  cyan: [0.024, 0.714, 0.831], // #06B6D4
  amber: [0.851, 0.467, 0.024], // #D97706
  amberBg: [1, 0.984, 0.922], // #FFFBEB
  amberText: [0.706, 0.325, 0.035], // #B45309
  red: [0.863, 0.149, 0.149], // #DC2626
  redBg: [0.996, 0.949, 0.949], // #FEF2F2
  redText: [0.725, 0.11, 0.11], // #B91C1C
  slateBg: [0.945, 0.961, 0.976], // #F1F5F9
  slateText: [0.278, 0.333, 0.412] // #475569
};

function rgbStr(rgb) {
  return rgb.map((v) => v.toFixed(3)).join(" ");
}

function pdfSafeText(raw, maxLen = 0) {
  let str = String(raw ?? "")
    .replaceAll("·", " - ")
    .replaceAll("—", " - ")
    .replaceAll("–", "-")
    .replaceAll("✓", "OK")
    .replaceAll("✗", "X")
    .replaceAll("⚠", "!")
    .replaceAll("≠", "!=")
    .replaceAll("→", "->")
    .replaceAll("…", "...");
  str = str.replace(/[^\x20-\x7E]/g, " ");
  str = str.replace(/\s+/g, " ").trim();
  if (maxLen > 0 && str.length > maxLen) {
    str = `${str.slice(0, Math.max(0, maxLen - 3))}...`;
  }
  return str.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

function fmtDate(d) {
  const dt = d instanceof Date ? d : new Date(d || Date.now());
  return dt.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function statusPalette(status) {
  if (status === "pass") return { bar: COLORS.green, bg: COLORS.greenBg, fg: COLORS.greenText };
  if (status === "warn") return { bar: COLORS.amber, bg: COLORS.amberBg, fg: COLORS.amberText };
  if (status === "fail") return { bar: COLORS.red, bg: COLORS.redBg, fg: COLORS.redText };
  return { bar: COLORS.brandBlue, bg: COLORS.slateBg, fg: COLORS.slateText };
}

function gradePalette(grade) {
  if (grade === "S" || grade === "A") return { bar: COLORS.green, bg: COLORS.greenBg, fg: COLORS.greenText };
  if (grade === "B") return { bar: COLORS.cyan, bg: COLORS.slateBg, fg: COLORS.brandBlue };
  if (grade === "C") return { bar: COLORS.amber, bg: COLORS.amberBg, fg: COLORS.amberText };
  if (grade === "D") return { bar: COLORS.red, bg: COLORS.redBg, fg: COLORS.redText };
  return { bar: COLORS.brandBlue, bg: COLORS.slateBg, fg: COLORS.slateText };
}

class PdfPageBuilder {
  constructor() {
    this.ops = [];
  }

  y(topY) {
    return PAGE_H - topY;
  }

  fillRect(x, topY, w, h, rgb) {
    this.ops.push(`${rgbStr(rgb)} rg ${x.toFixed(2)} ${this.y(topY + h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  strokeRect(x, topY, w, h, rgb, lineWidth = 0.6) {
    this.ops.push(
      `${lineWidth.toFixed(2)} w ${rgbStr(rgb)} RG ${x.toFixed(2)} ${this.y(topY + h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`
    );
  }

  fillAndStrokeRect(x, topY, w, h, fillRgb, strokeRgb, lineWidth = 0.6) {
    this.ops.push(
      `${lineWidth.toFixed(2)} w ${rgbStr(fillRgb)} rg ${rgbStr(strokeRgb)} RG ${x.toFixed(2)} ${this.y(topY + h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`
    );
  }

  text(x, topY, str, { font = "F1", size = 9, color = COLORS.textDark, maxLen = 0 } = {}) {
    const safe = pdfSafeText(str, maxLen);
    this.ops.push(
      `BT /${font} ${size.toFixed(1)} Tf ${rgbStr(color)} rg ${x.toFixed(2)} ${this.y(topY).toFixed(2)} Td (${safe}) Tj ET`
    );
  }

  textRight(rightX, topY, str, { font = "F1", size = 9, color = COLORS.textDark, maxLen = 0 } = {}) {
    const safe = pdfSafeText(str, maxLen);
    const unescaped = safe.replaceAll("\\(", "(").replaceAll("\\)", ")").replaceAll("\\\\", "\\");
    const widthFactor = font === "F3" ? 0.6 : font === "F2" ? 0.56 : 0.51;
    const estW = unescaped.length * size * widthFactor;
    this.text(Math.max(MARGIN, rightX - estW), topY, unescaped, { font, size, color });
  }

  toStream() {
    return this.ops.join("\n");
  }
}

function encodePdfPages(pageStreams) {
  const objects = [];
  const addObj = (content) => {
    objects.push(content);
    return objects.length;
  };

  const catalogId = addObj("");
  const pagesId = addObj("");
  const f1Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const f3Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");

  const pageIds = [];
  for (const stream of pageStreams) {
    const streamLen = Buffer.byteLength(stream, "latin1");
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  const chunks = [];
  const offsets = [0];
  let byteOffset = 0;
  const pushStr = (s) => {
    const buf = Buffer.from(s, "latin1");
    chunks.push(buf);
    byteOffset += buf.length;
  };

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteOffset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i <= objects.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.concat(chunks);
}

function drawFooter(pb, pageNum, totalPages) {
  pb.text(MARGIN, PAGE_H - 15, `Generated by browser-env-check v${PKG_VERSION} (Zero-dependency local auditor)`, {
    font: "F1",
    size: 7,
    color: COLORS.textMuted
  });
  const right =
    totalPages > 1
      ? `Page ${pageNum}/${totalPages}  |  https://www.anbobrowser.com/`
      : "https://www.anbobrowser.com/";
  pb.textRight(PAGE_W - MARGIN, PAGE_H - 15, right, { font: "F1", size: 7, color: COLORS.brandBlue });
}

function isDiffReport(report) {
  return Boolean(report && Array.isArray(report.differences) && Array.isArray(report.matchedFields));
}

function renderDiffPdfPages(title, diffReport, generatedAt) {
  const pb = new PdfPageBuilder();
  pb.fillRect(0, 0, PAGE_W, PAGE_H, COLORS.pageBg);
  pb.fillRect(0, 0, PAGE_W, 80, COLORS.brandDark);
  pb.fillRect(0, 77, PAGE_W, 3, COLORS.brandBlue);

  pb.text(MARGIN, 29, title || "BROWSER PROFILE DIFF REPORT", { font: "F2", size: 15, color: COLORS.white, maxLen: 54 });
  pb.text(
    MARGIN,
    47,
    `Matched Fields: ${diffReport.matchedCount}  |  Differences: ${diffReport.diffCount}  |  Identical: ${diffReport.identical ? "YES" : "NO"}`,
    { font: "F1", size: 8.5, color: [0.796, 0.835, 0.882] }
  );
  pb.text(MARGIN, 62, `Generated: ${generatedAt}`, { font: "F1", size: 7.5, color: [0.58, 0.639, 0.722] });

  const sim = typeof diffReport.similarityPct === "number" ? diffReport.similarityPct : 0;
  const gBoxX = PAGE_W - MARGIN - 134;
  pb.fillAndStrokeRect(gBoxX, 14, 134, 52, [0.118, 0.161, 0.231], COLORS.brandBlue, 1.2);
  pb.text(gBoxX + 12, 42, `${sim}%`, { font: "F2", size: 22, color: COLORS.cyan });
  pb.text(gBoxX + 12, 57, "Field Similarity", { font: "F1", size: 7.2, color: [0.796, 0.835, 0.882] });

  let curY = 96;
  const diffs = diffReport.differences || [];
  const rowH = 18;
  const cardH = 38 + 18 + Math.max(diffs.length, 1) * rowH + 10;
  pb.fillAndStrokeRect(MARGIN, curY, CONTENT_W, cardH, COLORS.cardBg, COLORS.cardBorder, 0.6);
  pb.fillRect(MARGIN + 10, curY + 10, 3, 12, COLORS.brandBlue);
  pb.text(MARGIN + 18, curY + 19.5, "01  DIFFERING PROFILE FIELDS", { font: "F2", size: 8.5, color: COLORS.textDark });

  const tblX = MARGIN + 10;
  const tblW = CONTENT_W - 20;
  let rY = curY + 30;
  pb.fillRect(tblX, rY, tblW, 18, COLORS.slateBg);
  pb.text(tblX + 6, rY + 12, "FIELD", { font: "F2", size: 7, color: COLORS.textMuted });
  pb.text(tblX + 140, rY + 12, "PROFILE A", { font: "F2", size: 7, color: COLORS.textMuted });
  pb.text(tblX + 330, rY + 12, "PROFILE B", { font: "F2", size: 7, color: COLORS.textMuted });
  rY += 18;

  if (diffs.length === 0) {
    pb.text(tblX + 6, rY + 12, "No differences found - both profiles share identical values across all checked fields.", {
      font: "F1",
      size: 7.5,
      color: COLORS.greenText
    });
    rY += rowH;
  } else {
    for (let i = 0; i < Math.min(diffs.length, 24); i += 1) {
      const d = diffs[i];
      if (i % 2 === 1) pb.fillRect(tblX, rY, tblW, rowH, COLORS.rowAlt);
      pb.text(tblX + 6, rY + 12, d.field, { font: "F2", size: 7.3, color: COLORS.textDark, maxLen: 26 });
      pb.text(tblX + 140, rY + 12, String(d.profileA ?? "-"), { font: "F3", size: 6.7, color: COLORS.amberText, maxLen: 34 });
      pb.text(tblX + 330, rY + 12, String(d.profileB ?? "-"), { font: "F3", size: 6.7, color: COLORS.brandBlue, maxLen: 34 });
      rY += rowH;
    }
  }
  pb.strokeRect(tblX, curY + 30, tblW, rY - (curY + 30), COLORS.cardBorder, 0.5);

  curY += cardH + 14;
  const matchedText = diffReport.matchedFields.length > 0 ? diffReport.matchedFields.join(", ") : "None";
  pb.fillAndStrokeRect(MARGIN, curY, CONTENT_W, 56, COLORS.cardBg, COLORS.cardBorder, 0.6);
  pb.fillRect(MARGIN + 10, curY + 10, 3, 12, COLORS.brandBlue);
  pb.text(MARGIN + 18, curY + 19.5, "02  MATCHED FIELDS", { font: "F2", size: 8.5, color: COLORS.textDark });
  pb.text(MARGIN + 12, curY + 40, matchedText, { font: "F3", size: 7.1, color: COLORS.textBody, maxLen: 108 });

  return [pb];
}

/**
 * Generate a zero-dependency vector PDF 1.4 report for 6-dimension audits, header checks, or profile diffs.
 */
export function generatePdfReport(title, report = {}, options = {}) {
  const generatedAt = fmtDate(options.generatedAt || new Date());

  if (isDiffReport(report)) {
    const builders = renderDiffPdfPages(title, report, generatedAt);
    builders.forEach((b, idx) => drawFooter(b, idx + 1, builders.length));
    return encodePdfPages(builders.map((b) => b.toStream()));
  }

  const dims = Array.isArray(report.dimensions)
    ? report.dimensions
    : [
        {
          id: "checks",
          label: "Consistency Checks",
          score: typeof report.score === "number" ? report.score : 100,
          grade: report.grade || "N/A",
          status: (report.score ?? 100) >= 85 ? "pass" : (report.score ?? 100) >= 65 ? "warn" : "fail",
          checks: Array.isArray(report.checks) ? report.checks : []
        }
      ];

  const builders = [];
  let pb = new PdfPageBuilder();
  builders.push(pb);

  const startNewPage = (isCont = false) => {
    if (isCont) {
      pb = new PdfPageBuilder();
      builders.push(pb);
    }
    pb.fillRect(0, 0, PAGE_W, PAGE_H, COLORS.pageBg);
    if (!isCont) {
      pb.fillRect(0, 0, PAGE_W, 82, COLORS.brandDark);
      pb.fillRect(0, 79, PAGE_W, 3, COLORS.brandBlue);
      pb.text(MARGIN, 29, title || "BROWSER-ENV-CHECK 6-DIMENSION AUDIT", {
        font: "F2",
        size: 15,
        color: COLORS.white,
        maxLen: 52
      });
      const egressTxt = report.egress?.ip
        ? `Egress: ${report.egress.ip} (${report.egress.countryCode || "?"} / ${report.egress.timeZone || "?"})`
        : "Egress: offline / local";
      const lieTxt = typeof report.lieCount === "number" ? `lieCount: ${report.lieCount}` : "Header/Env mode";
      pb.text(MARGIN, 47, `${lieTxt}  |  Issues: ${report.issues?.length ?? 0}  |  ${egressTxt}`, {
        font: "F1",
        size: 8.3,
        color: [0.796, 0.835, 0.882],
        maxLen: 68
      });
      pb.text(MARGIN, 62, `Generated: ${generatedAt}  |  browser-env-check v${PKG_VERSION}`, {
        font: "F1",
        size: 7.4,
        color: [0.58, 0.639, 0.722]
      });

      const gp = gradePalette(report.grade);
      const gBoxX = PAGE_W - MARGIN - 126;
      pb.fillAndStrokeRect(gBoxX, 14, 126, 52, [0.118, 0.161, 0.231], gp.bar, 1.2);
      pb.text(gBoxX + 12, 50, String(report.grade || "N/A"), { font: "F2", size: 28, color: gp.bar });
      pb.text(gBoxX + 54, 34, `${report.score ?? 0}/100`, { font: "F2", size: 12, color: COLORS.white });
      pb.text(gBoxX + 54, 49, "Audit Score", { font: "F1", size: 7.2, color: [0.796, 0.835, 0.882] });
      return 94;
    }

    pb.fillRect(0, 0, PAGE_W, 44, COLORS.brandDark);
    pb.fillRect(0, 41, PAGE_W, 3, COLORS.brandBlue);
    pb.text(MARGIN, 27, `${title || "BROWSER-ENV-CHECK AUDIT"}  (CONTINUED)`, {
      font: "F2",
      size: 11.5,
      color: COLORS.white
    });
    return 58;
  };

  let curY = startNewPage(false);

  for (let idx = 0; idx < dims.length; idx += 1) {
    const d = dims[idx];
    const checks = Array.isArray(d.checks) ? d.checks : [];
    const cardH = 34 + Math.max(checks.length, 1) * 15 + 8;
    if (curY + cardH > PAGE_H - 36) {
      curY = startNewPage(true);
    }

    const sp = statusPalette(d.status);
    pb.fillAndStrokeRect(MARGIN, curY, CONTENT_W, cardH, COLORS.cardBg, COLORS.cardBorder, 0.6);
    pb.fillRect(MARGIN + 10, curY + 10, 3, 12, sp.bar);
    pb.text(MARGIN + 18, curY + 19.5, `0${idx + 1}  ${String(d.label || "").toUpperCase()}`, {
      font: "F2",
      size: 8.4,
      color: COLORS.textDark
    });

    const barW = 120;
    const barX = PAGE_W - MARGIN - 196;
    pb.fillRect(barX, curY + 12, barW, 7, COLORS.slateBg);
    pb.fillRect(barX, curY + 12, Math.max(2, (barW * Math.max(0, Math.min(100, d.score))) / 100), 7, sp.bar);
    pb.textRight(PAGE_W - MARGIN - 12, curY + 19, `${d.grade} - ${d.score}/100`, {
      font: "F2",
      size: 7.6,
      color: sp.fg
    });

    let cY = curY + 33;
    if (checks.length === 0) {
      pb.text(MARGIN + 14, cY + 8, "No checks recorded for this dimension.", {
        font: "F1",
        size: 7.3,
        color: COLORS.textMuted
      });
    } else {
      for (const chk of checks) {
        const cp = statusPalette(chk.status);
        const tag = String(chk.status || "skip").toUpperCase();
        pb.fillRect(MARGIN + 12, cY - 1, 34, 11, cp.bg);
        pb.text(MARGIN + 16, cY + 7.2, tag, { font: "F2", size: 6.1, color: cp.fg });
        pb.text(MARGIN + 52, cY + 7.5, `${chk.label}: `, { font: "F2", size: 7.1, color: COLORS.textDark, maxLen: 34 });
        const labelOffset = Math.min(155, String(chk.label || "").length * 4.1 + 10);
        pb.text(MARGIN + 52 + labelOffset, cY + 7.5, String(chk.detail || ""), {
          font: "F1",
          size: 7.0,
          color: COLORS.textBody,
          maxLen: Math.max(42, Math.floor((CONTENT_W - 68 - labelOffset) / 3.9))
        });
        cY += 15;
      }
    }

    curY += cardH + 9;
  }

  const recs = Array.isArray(report.recommendations) ? report.recommendations : [];
  if (recs.length > 0) {
    const recLines = recs.slice(0, 5);
    const recH = 28 + recLines.length * 13 + 8;
    if (curY + recH > PAGE_H - 34) {
      curY = startNewPage(true);
    }
    pb.fillAndStrokeRect(MARGIN, curY, CONTENT_W, recH, COLORS.brandDark, COLORS.brandBlue, 0.8);
    pb.fillRect(MARGIN + 10, curY + 10, 3, 12, COLORS.brandBlue);
    pb.text(MARGIN + 18, curY + 19.5, "ACTIONABLE RECOMMENDATIONS", { font: "F2", size: 8.4, color: COLORS.white });
    let rY = curY + 34;
    for (const r of recLines) {
      pb.text(MARGIN + 14, rY, `- ${r}`, { font: "F1", size: 7.2, color: [0.886, 0.91, 0.941], maxLen: 108 });
      rY += 13;
    }
  }

  builders.forEach((b, i) => drawFooter(b, i + 1, builders.length));
  return encodePdfPages(builders.map((b) => b.toStream()));
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Render an offline HTML diff report for compareProfiles() output.
 */
export function renderDiffHtmlReport(title, diffReport) {
  const rowsHtml =
    diffReport.differences.length === 0
      ? `<tr><td colspan="3" style="color:#047857;font-weight:600">All checked profile fields match identically.</td></tr>`
      : diffReport.differences
          .map(
            (d) =>
              `<tr><td><strong>${escapeHtml(d.field)}</strong></td><td class="mono">${escapeHtml(String(d.profileA ?? "-"))}</td><td class="mono">${escapeHtml(String(d.profileB ?? "-"))}</td></tr>`
          )
          .join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#F6F9FC;color:#0F172A;padding:32px 20px;line-height:1.5}
.wrap{max-width:900px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
.hero{background:#FFFFFF;border:1px solid #DCE4EE;border-radius:16px;padding:24px 28px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.hero h1{font-size:22px;font-weight:800}
.hero p{color:#475569;font-size:14px;margin-top:4px}
.sim{font-size:30px;font-weight:900;color:#0958D9}
.card{background:#FFFFFF;border:1px solid #DCE4EE;border-radius:14px;padding:18px 22px}
.card h3{font-size:15px;font-weight:700;margin-bottom:10px}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;padding:8px;border-bottom:1px solid #DCE4EE;color:#64748B;font-size:12px}
td{padding:8px;border-bottom:1px solid #F1F5F9;word-break:break-word}
.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.footer{text-align:center;font-size:12px;color:#64748B;padding:8px}
.footer a{color:#0958D9;text-decoration:none}
</style></head><body><div class="wrap">
<div class="hero"><div><h1>${escapeHtml(title)}</h1><p>Matched: ${diffReport.matchedCount} · Differences: ${diffReport.diffCount} · Identical: ${diffReport.identical ? "Yes" : "No"}</p></div><div class="sim">${diffReport.similarityPct ?? 0}%</div></div>
<section class="card"><h3>Field Differences (${diffReport.diffCount})</h3><table><thead><tr><th>Field</th><th>Profile A</th><th>Profile B</th></tr></thead><tbody>${rowsHtml}</tbody></table></section>
<section class="card"><h3>Matched Fields (${diffReport.matchedCount})</h3><p class="mono">${escapeHtml(diffReport.matchedFields.join(", ") || "None")}</p></section>
<div class="footer">Generated by <a href="https://github.com/anbobrowser/browser-env-check">browser-env-check v${escapeHtml(PKG_VERSION)}</a> · <a href="https://www.anbobrowser.com/">AnBoBrowser</a></div>
</div></body></html>`;
}

/**
 * Format compareProfiles() output for terminal display.
 */
export function formatDiffTerminal(title, diffReport) {
  const lines = [];
  lines.push(`${title}  (Similarity: ${diffReport.similarityPct ?? 0}%, Matched: ${diffReport.matchedCount}, Diffs: ${diffReport.diffCount})`);
  lines.push("-".repeat(72));
  if (diffReport.differences.length === 0) {
    lines.push("[IDENTICAL] Both snapshots match across all compared fields.");
  } else {
    for (const d of diffReport.differences) {
      lines.push(`[DIFF] ${d.field.padEnd(24)} A=${JSON.stringify(d.profileA)}  vs  B=${JSON.stringify(d.profileB)}`);
    }
  }
  if (diffReport.matchedFields.length > 0) {
    lines.push("");
    lines.push(`Matched (${diffReport.matchedCount}): ${diffReport.matchedFields.join(", ")}`);
  }
  return lines.join("\n");
}

/**
 * Write a report file as PDF (default) or HTML (when extension is .html/.htm).
 */
export async function writeReportFile(filePath, title, report, options = {}) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  if (ext === ".html" || ext === ".htm") {
    const html = isDiffReport(report) ? renderDiffHtmlReport(title, report) : renderHtmlReport(title, report);
    await fs.writeFile(filePath, html, "utf-8");
    return { format: "html", bytes: Buffer.byteLength(html, "utf-8") };
  }
  const pdf = generatePdfReport(title, report, options);
  await fs.writeFile(filePath, pdf);
  return { format: "pdf", bytes: pdf.length };
}
