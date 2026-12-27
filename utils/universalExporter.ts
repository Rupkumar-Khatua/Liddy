import {
  AgentChartSpec,
  AgentCsvExportSpec,
  AgentPdfReportSpec,
  ExportFormat,
  Invoice,
  MindMapNode,
  SlideItem,
  Transaction,
} from '../types';
import {
  buildAgentPdfBlob,
  buildInvoicePdfBlob,
  buildSlidesPdfBlob,
  downloadBlobDirect,
} from './agentPdfBuilder';
import { cleanReportLine } from './textClean';

// ─── Safe Filename & Escaping Helpers ────────────────────────────────────────

export function sanitizeFilenameBase(raw: string, fallback = 'export'): string {
  const base = String(raw || fallback)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || fallback;
}

function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function neutralizeSpreadsheetCell(val: unknown): string {
  const str = String(val ?? '').trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(val: unknown): string {
  const safe = neutralizeSpreadsheetCell(val);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

// ─── Zero-Dependency Pure-TS ZIP Builder (CRC32 + Store) for DOCX & XLSX ─────

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBlob(files: Array<{ path: string; content: string | Uint8Array }>, mimeType: string): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const dataBytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Store (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.length;
  }
  output.set(eocd, pos);

  return new Blob([output], { type: mimeType });
}

// ─── Native OOXML Word (.docx) Builder ───────────────────────────────────────

export interface DocxDocumentModel {
  title: string;
  subtitle?: string;
  generatedAt?: string;
  kpis?: Array<{ label: string; value: string; delta?: string }>;
  sections: Array<{
    heading: string;
    summary?: string;
    bullets?: string[];
    table?: { headers: string[]; rows: Array<Array<string | number>> };
  }>;
}

function buildDocxParagraph(
  text: string,
  opts?: { bold?: boolean; sizePt?: number; colorHex?: string; spacingAfter?: number; bullet?: boolean }
): string {
  const sz = Math.round((opts?.sizePt ?? 10.5) * 2);
  const after = opts?.spacingAfter ?? 120;
  const color = opts?.colorHex ? `<w:color w:val="${opts.colorHex}"/>` : '';
  const bold = opts?.bold ? '<w:b/>' : '';
  const indent = opts?.bullet ? '<w:ind w:left="360" w:hanging="180"/>' : '';
  const prefix = opts?.bullet ? '•  ' : '';
  return `<w:p><w:pPr><w:spacing w:after="${after}"/>${indent}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${bold}${color}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${escapeXml(prefix + cleanReportLine(text))}</w:t></w:r></w:p>`;
}

function buildDocxTable(headers: string[], rows: Array<Array<string | number>>): string {
  const colCount = Math.max(1, headers.length);
  const cellWidth = Math.floor(9360 / colCount);
  const headerCells = headers
    .map(
      (h) =>
        `<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="181E2E"/><w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="18"/></w:rPr><w:t>${escapeXml(cleanReportLine(h))}</w:t></w:r></w:p></w:tc>`
    )
    .join('');

  const bodyRows = rows
    .slice(0, 120)
    .map((row, rIdx) => {
      const fill = rIdx % 2 === 1 ? 'F6F7FB' : 'FFFFFF';
      const cells = headers
        .map((_, cIdx) => {
          const val = row[cIdx] !== undefined ? row[cIdx] : '';
          return `<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="75" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="1E2430"/></w:rPr><w:t xml:space="preserve">${escapeXml(cleanReportLine(val))}</w:t></w:r></w:p></w:tc>`;
        })
        .join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');

  return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D8DCE6"/><w:bottom w:val="single" w:sz="6" w:color="CBD2E0"/><w:insideH w:val="single" w:sz="4" w:color="E5E8F0"/></w:tblBorders></w:tblPr><w:tr>${headerCells}</w:tr>${bodyRows}</w:tbl><w:p><w:pPr><w:spacing w:after="140"/></w:pPr></w:p>`;
}

export function buildDocxBlob(doc: DocxDocumentModel): Blob {
  const parts: string[] = [];
  parts.push(buildDocxParagraph(doc.title || 'Executive Report', { bold: true, sizePt: 20, colorHex: '111827', spacingAfter: 80 }));
  const metaLine = [doc.subtitle, doc.generatedAt ? `Generated ${doc.generatedAt}` : ''].filter(Boolean).join('  |  ');
  if (metaLine) {
    parts.push(buildDocxParagraph(metaLine, { sizePt: 10, colorHex: '525866', spacingAfter: 200 }));
  }

  if (doc.kpis && doc.kpis.length > 0) {
    parts.push(buildDocxParagraph('Executive Metrics', { bold: true, sizePt: 13, colorHex: '1E3A8A', spacingAfter: 100 }));
    parts.push(
      buildDocxTable(
        ['Metric', 'Value', 'Context'],
        doc.kpis.map((k) => [k.label, k.value, k.delta || 'Current Period'])
      )
    );
  }

  for (const section of doc.sections || []) {
    parts.push(buildDocxParagraph(section.heading, { bold: true, sizePt: 13.5, colorHex: '111827', spacingAfter: 90 }));
    if (section.summary) {
      parts.push(buildDocxParagraph(section.summary, { sizePt: 10.5, colorHex: '334155', spacingAfter: 110 }));
    }
    for (const b of section.bullets || []) {
      parts.push(buildDocxParagraph(b, { sizePt: 10.2, colorHex: '1F2937', spacingAfter: 75, bullet: true }));
    }
    if (section.table && section.table.headers?.length > 0) {
      parts.push(buildDocxTable(section.table.headers, section.table.rows || []));
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${parts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildZipBlob(
    [
      { path: '[Content_Types].xml', content: contentTypesXml },
      { path: '_rels/.rels', content: rootRelsXml },
      { path: 'word/document.xml', content: documentXml },
    ],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

// ─── Native OOXML Excel (.xlsx) Multi-Sheet Workbook Builder ─────────────────

export interface XlsxSheetSpec {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

function excelColLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function buildXlsxWorksheetXml(sheet: XlsxSheetSpec): string {
  const allRows: Array<{ cells: Array<string | number>; isHeader: boolean }> = [
    { cells: sheet.headers, isHeader: true },
    ...sheet.rows.slice(0, 5000).map((r) => ({ cells: r, isHeader: false })),
  ];

  const colCount = Math.max(1, sheet.headers.length);
  const colsXml = `<cols>${Array.from({ length: colCount })
    .map((_, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${idx === 0 ? 28 : 18}" customWidth="1"/>`)
    .join('')}</cols>`;

  const rowsXml = allRows
    .map((rowObj, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = rowObj.cells
        .slice(0, colCount)
        .map((val, cIdx) => {
          const ref = `${excelColLetter(cIdx)}${rowNum}`;
          if (!rowObj.isHeader && typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" s="2"><v>${val}</v></c>`;
          }
          const strVal = neutralizeSpreadsheetCell(cleanReportLine(val));
          const styleId = rowObj.isHeader ? '1' : '0';
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(strVal)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}"${rowObj.isHeader ? ' ht="24" customHeight="1"' : ''}>${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

export function buildXlsxBlob(sheets: XlsxSheetSpec[]): Blob {
  const safeSheets = (sheets.length > 0 ? sheets : [{ name: 'Data', headers: ['Item'], rows: [] }]).map((s, idx) => ({
    ...s,
    name:
      String(s.name || `Sheet${idx + 1}`)
        .replace(/[\\/?*[\]:]/g, ' ')
        .trim()
        .slice(0, 30) || `Sheet${idx + 1}`,
  }));

  const contentTypesOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${contentTypesOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const wbSheetsXml = safeSheets
    .map((s, idx) => `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('\n    ');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${wbSheetsXml}
  </sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF1F2937"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF181E2E"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const files: Array<{ path: string; content: string }> = [
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/_rels/workbook.xml.rels', content: wbRelsXml },
    { path: 'xl/styles.xml', content: stylesXml },
  ];

  safeSheets.forEach((sheet, idx) => {
    files.push({
      path: `xl/worksheets/sheet${idx + 1}.xml`,
      content: buildXlsxWorksheetXml(sheet),
    });
  });

  return buildZipBlob(files, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

// ─── Interactive Standalone HTML Builders (Dashboards, Reports, Slides) ──────

function renderChartSvgHtml(chart: AgentChartSpec): string {
  const data = (chart.data || []).slice(0, 10);
  if (!data.length) return '';
  const maxVal = Math.max(1, ...data.map((d) => Math.abs(Number(d.value) || 0)));
  const cur = escapeHtml(chart.currencySymbol || '');
  const colors = ['#4F46E5', '#10B981', '#0EA5E9', '#F59E0B', '#EC4899', '#8B5CF6'];

  const rowsHtml = data
    .map((d, i) => {
      const val = Number(d.value) || 0;
      const pct = Math.max(3, Math.min(100, Math.round((Math.abs(val) / maxVal) * 100)));
      const color = colors[i % colors.length];
      return `<div class="bar-row">
        <div class="bar-label">${escapeHtml(d.label)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
        <div class="bar-val">${cur}${escapeHtml(val.toLocaleString('en-US', { maximumFractionDigits: 2 }))}</div>
      </div>`;
    })
    .join('');

  return `<section class="card chart-card">
    <div class="card-head">
      <h3>${escapeHtml(chart.title)}</h3>
      ${chart.subtitle ? `<p class="muted">${escapeHtml(chart.subtitle)}</p>` : ''}
    </div>
    <div class="bar-list">${rowsHtml}</div>
  </section>`;
}

export function buildInteractiveHtmlReport(report: AgentPdfReportSpec, charts: AgentChartSpec[] = []): string {
  const allCharts = charts.length ? charts : report.charts || [];
  const kpiHtml = (report.kpis || [])
    .map(
      (k) => `<div class="kpi">
      <div class="kpi-label">${escapeHtml(k.label)}</div>
      <div class="kpi-val">${escapeHtml(k.value)}</div>
      ${k.delta ? `<div class="kpi-delta">${escapeHtml(k.delta)}</div>` : ''}
    </div>`
    )
    .join('');

  const sectionsHtml = (report.sections || [])
    .map((sec) => {
      const bullets = (sec.bullets || []).map((b) => `<li>${escapeHtml(cleanReportLine(b))}</li>`).join('');
      const table =
        sec.table && sec.table.headers?.length
          ? `<div class="table-wrap"><table><thead><tr>${sec.table.headers
              .map((h) => `<th>${escapeHtml(h)}</th>`)
              .join('')}</tr></thead><tbody>${(sec.table.rows || [])
              .map((r) => `<tr>${sec.table!.headers.map((_, i) => `<td>${escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`)
              .join('')}</tbody></table></div>`
          : '';
      return `<section class="card">
        <h2>${escapeHtml(sec.heading)}</h2>
        ${sec.summary ? `<p class="lead">${escapeHtml(sec.summary)}</p>` : ''}
        ${bullets ? `<ul>${bullets}</ul>` : ''}
        ${table}
      </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(report.title || 'Interactive Financial Dashboard')}</title>
<style>
  :root { color-scheme: light dark; --bg:#0B0E17; --surface:#121726; --border:rgba(255,255,255,.09); --ink:#F3F5FA; --muted:#9BA3B5; --accent:#6366F1; }
  @media (prefers-color-scheme: light) { :root { --bg:#F6F7FB; --surface:#FFFFFF; --border:#E5E7EB; --ink:#111827; --muted:#6B7280; --accent:#4F46E5; } }
  * { box-sizing:border-box; }
  body { margin:0; font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:var(--bg); color:var(--ink); line-height:1.55; padding:32px 20px 64px; }
  .shell { max-width:1040px; margin:0 auto; display:grid; gap:20px; }
  header.hero { background:linear-gradient(135deg,#111827,#1E1B4B); color:#fff; border-radius:20px; padding:28px 32px; }
  header.hero h1 { margin:6px 0 8px; font-size:28px; letter-spacing:-0.02em; }
  .eyebrow { font-size:11px; text-transform:uppercase; letter-spacing:0.14em; color:#A5B4FC; font-weight:700; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:14px; }
  .kpi { background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:16px 18px; }
  .kpi-label { font-size:11px; text-transform:uppercase; letter-spacing:0.1em; color:var(--muted); font-weight:600; }
  .kpi-val { font-size:24px; font-weight:700; margin-top:6px; font-variant-numeric:tabular-nums; }
  .kpi-delta { font-size:12px; color:#10B981; margin-top:4px; font-weight:600; }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:18px; padding:22px 24px; }
  .card h2, .card h3 { margin:0 0 12px; font-size:18px; letter-spacing:-0.01em; }
  .muted { color:var(--muted); font-size:13px; margin:0 0 14px; }
  .lead { font-size:14.5px; color:var(--muted); margin:0 0 12px; }
  .bar-list { display:grid; gap:12px; }
  .bar-row { display:grid; grid-template-columns:160px 1fr 110px; align-items:center; gap:12px; font-size:13px; }
  .bar-track { height:12px; border-radius:999px; background:rgba(148,163,184,0.18); overflow:hidden; }
  .bar-fill { height:100%; border-radius:999px; }
  .bar-val { text-align:right; font-weight:700; font-variant-numeric:tabular-nums; }
  ul { margin:0; padding-left:20px; display:grid; gap:8px; font-size:14px; }
  .table-wrap { overflow-x:auto; margin-top:14px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--border); font-variant-numeric:tabular-nums; }
  th { font-size:11px; text-transform:uppercase; letter-spacing:0.08em; color:var(--muted); }
  @media print { body { background:#fff; color:#111; padding:0; } .card { break-inside:avoid; } }
</style>
</head>
<body>
  <main class="shell">
    <header class="hero">
      <div class="eyebrow">Interactive Analytical Report</div>
      <h1>${escapeHtml(report.title || 'Financial Intelligence Report')}</h1>
      <div style="opacity:.82;font-size:14px;">${escapeHtml(report.subtitle || '')}${report.generatedAt ? ` &nbsp;•&nbsp; ${escapeHtml(report.generatedAt)}` : ''}</div>
    </header>
    ${kpiHtml ? `<div class="kpis">${kpiHtml}</div>` : ''}
    ${allCharts.map(renderChartSvgHtml).join('')}
    ${sectionsHtml}
  </main>
</body>
</html>`;
}

export function buildInteractiveSlidesHtml(slides: SlideItem[], deckTitle: string): string {
  const slideCards = slides
    .map(
      (s, i) => `<section class="slide" data-idx="${i}">
      <div class="slide-meta">SLIDE ${String(i + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}</div>
      <h2>${escapeHtml(s.title)}</h2>
      ${s.subtitle ? `<p class="sub">${escapeHtml(s.subtitle)}</p>` : ''}
      ${s.metricHighlight ? `<div class="metric">${escapeHtml(s.metricHighlight)}</div>` : ''}
      <ul>${(s.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
      ${
        s.chartBars && s.chartBars.length
          ? `<div class="bars">${s.chartBars
              .map((b, bi) => {
                const palette = ['#2563EB','#0D9488','#7C3AED','#D97706','#E11D48','#0284C7','#4F46E5','#16A34A','#EA580C','#C026D3','#0891B2','#65A30D'];
                const barColor = palette[bi % palette.length];
                const max = Math.max(1, ...s.chartBars!.map((x) => Math.abs(Number(x.value) || 0)));
                const w = Math.max(4, Math.round((Math.abs(Number(b.value) || 0) / max) * 100));
                return `<div class="brow"><span>${escapeHtml(b.label)}</span><div class="btrack"><div class="bfill" style="width:${w}%;background:${barColor}"></div></div><strong>${escapeHtml(b.value)}${escapeHtml(b.unit || '')}</strong></div>`;
              })
              .join('')}</div>`
          : ''
      }
    </section>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(deckTitle || 'Interactive Presentation Deck')}</title>
<style>
  * { box-sizing:border-box; }
  body { margin:0; font-family:Inter,-apple-system,sans-serif; background:#090D16; color:#F8FAFC; padding:28px 20px 64px; }
  .deck { max-width:960px; margin:0 auto; display:grid; gap:22px; }
  .slide { background:linear-gradient(155deg,#12192B,#0F1524); border:1px solid rgba(255,255,255,.1); border-radius:22px; padding:34px 36px; min-height:360px; display:flex; flex-direction:column; justify-content:center; }
  .slide-meta { font-size:11px; letter-spacing:.15em; color:#818CF8; font-weight:700; margin-bottom:10px; }
  h2 { margin:0 0 10px; font-size:28px; letter-spacing:-0.02em; }
  .sub { margin:0 0 18px; color:#94A3B8; font-size:15px; }
  .metric { display:inline-block; align-self:flex-start; background:rgba(99,102,241,.18); border:1px solid rgba(129,140,248,.35); color:#E0E7FF; padding:8px 14px; border-radius:12px; font-weight:700; margin-bottom:16px; }
  ul { margin:0; padding-left:20px; display:grid; gap:10px; font-size:15px; color:#E2E8F0; }
  .bars { margin-top:18px; display:grid; gap:10px; }
  .brow { display:grid; grid-template-columns:150px 1fr 80px; gap:10px; align-items:center; font-size:13px; }
  .btrack { height:10px; background:rgba(255,255,255,.1); border-radius:999px; overflow:hidden; }
  .bfill { height:100%; background:linear-gradient(90deg,#6366F1,#10B981); border-radius:999px; }
</style>
</head>
<body><main class="deck">${slideCards}</main></body>
</html>`;
}

// ─── Format Parsing Helper (Natural Language -> Exact Format) ────────────────

export function detectRequestedExportFormat(text: string): ExportFormat | null {
  const lower = String(text || '').toLowerCase();
  if (!lower) return null;
  if (/\b(docx|word\s*doc|ms\s*word|microsoft\s*word|\.docx)\b/.test(lower)) return 'docx';
  if (/\b(xlsx|excel|spreadsheet|workbook|\.xlsx)\b/.test(lower)) return 'xlsx';
  if (/\b(pptx|powerpoint|power\s*point|keynote|\.pptx)\b/.test(lower)) return 'pptx';
  if (/\b(markdown|\.md\b|\bmd\s+file|\bin\s+md\b)\b/.test(lower)) return 'md';
  if (/\b(csv|\.csv)\b/.test(lower)) return 'csv';
  if (/\b(json|\.json)\b/.test(lower)) return 'json';
  if (/\b(html|interactive\s+html|web\s*page|\.html)\b/.test(lower)) return 'html';
  if (/\b(svg|vector|\.svg)\b/.test(lower)) return 'svg';
  if (/\b(jpg|jpeg|\.jpg|\.jpeg)\b/.test(lower)) return 'jpg';
  if (/\b(png|\.png)\b/.test(lower)) return 'png';
  if (/\b(pdf|\.pdf)\b/.test(lower)) return 'pdf';
  return null;
}

// ─── Visual Raster / Vector Export (PNG, JPG, SVG) ───────────────────────────

export async function exportSvgElementAsFormat(
  svgEl: SVGSVGElement,
  filenameBase: string,
  format: 'png' | 'jpg' | 'svg',
  bgHex = '#FFFFFF'
): Promise<boolean> {
  const base = sanitizeFilenameBase(filenameBase, 'visual');
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const rect = svgEl.getBoundingClientRect();
  const width = Math.max(400, Math.round(rect.width || Number(svgEl.getAttribute('width')) || 800));
  const height = Math.max(260, Math.round(rect.height || Number(svgEl.getAttribute('height')) || 480));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  const serializer = new XMLSerializer();
  const svgMarkup = serializer.serializeToString(clone);

  if (format === 'svg') {
    downloadBlobDirect(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
    return true;
  }

  return new Promise((resolve) => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(false);
          return;
        }
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(url);
            if (!blob) {
              resolve(false);
              return;
            }
            downloadBlobDirect(blob, `${base}.${format}`);
            resolve(true);
          },
          mime,
          0.95
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(false);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });
}

export async function exportImageUrlAsFormat(
  imageUrl: string,
  filenameBase: string,
  format: 'png' | 'jpg' | 'svg'
): Promise<boolean> {
  const base = sanitizeFilenameBase(filenameBase, 'artwork');
  if (format === 'svg') {
    if (imageUrl.startsWith('data:image/svg+xml')) {
      const resp = await fetch(imageUrl);
      const blob = await resp.blob();
      downloadBlobDirect(blob, `${base}.svg`);
      return true;
    }
    const wrapperSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><image href="${escapeXml(imageUrl)}" width="1280" height="720" preserveAspectRatio="xMidYMid slice"/></svg>`;
    downloadBlobDirect(new Blob([wrapperSvg], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
    return true;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || 1280;
        const h = img.naturalHeight || 720;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(false);
          return;
        }
        if (format === 'jpg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(false);
              return;
            }
            downloadBlobDirect(blob, `${base}.${format}`);
            resolve(true);
          },
          format === 'jpg' ? 'image/jpeg' : 'image/png',
          0.95
        );
      } catch {
        resolve(false);
      }
    };
    img.onerror = () => resolve(false);
    img.src = imageUrl;
  });
}

// ─── Domain Multi-Format Routers ─────────────────────────────────────────────

export function exportReportInFormat(
  report: AgentPdfReportSpec,
  format: ExportFormat,
  charts?: AgentChartSpec[]
): void {
  const base = sanitizeFilenameBase(report.filename || report.title, 'executive-report');
  const mergedCharts = charts || report.charts || [];

  switch (format) {
    case 'docx': {
      const blob = buildDocxBlob({
        title: report.title,
        subtitle: report.subtitle,
        generatedAt: report.generatedAt,
        kpis: report.kpis,
        sections: report.sections,
      });
      downloadBlobDirect(blob, `${base}.docx`);
      return;
    }
    case 'md': {
      const lines: string[] = [
        `# ${cleanReportLine(report.title)}`,
        report.subtitle ? `> ${cleanReportLine(report.subtitle)}` : '',
        report.generatedAt ? `_Prepared: ${report.generatedAt}_` : '',
        '',
      ];
      if (report.kpis?.length) {
        lines.push('## Key Metrics', '', '| Metric | Value | Context |', '| --- | --- | --- |');
        report.kpis.forEach((k) => lines.push(`| ${cleanReportLine(k.label)} | ${cleanReportLine(k.value)} | ${cleanReportLine(k.delta || '')} |`));
        lines.push('');
      }
      for (const sec of report.sections || []) {
        lines.push(`## ${cleanReportLine(sec.heading)}`, '');
        if (sec.summary) lines.push(cleanReportLine(sec.summary), '');
        (sec.bullets || []).forEach((b) => lines.push(`- ${cleanReportLine(b)}`));
        if (sec.bullets?.length) lines.push('');
        if (sec.table?.headers?.length) {
          lines.push(`| ${sec.table.headers.map(cleanReportLine).join(' | ')} |`);
          lines.push(`| ${sec.table.headers.map(() => '---').join(' | ')} |`);
          (sec.table.rows || []).forEach((r) => {
            lines.push(`| ${sec.table!.headers.map((_, i) => cleanReportLine(r[i] ?? '')).join(' | ')} |`);
          });
          lines.push('');
        }
      }
      downloadBlobDirect(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
      return;
    }
    case 'xlsx': {
      const sheets: XlsxSheetSpec[] = [];
      if (report.kpis?.length) {
        sheets.push({
          name: 'KPIs',
          headers: ['Metric', 'Value', 'Context'],
          rows: report.kpis.map((k) => [k.label, k.value, k.delta || '']),
        });
      }
      (report.sections || []).forEach((sec, idx) => {
        if (sec.table?.headers?.length) {
          sheets.push({
            name: sec.heading.slice(0, 26) || `Table ${idx + 1}`,
            headers: sec.table.headers,
            rows: sec.table.rows || [],
          });
        }
      });
      if (!sheets.length) {
        sheets.push({
          name: 'Summary',
          headers: ['Section', 'Insight'],
          rows: (report.sections || []).flatMap((sec) =>
            (sec.bullets || [sec.summary || '']).map((b) => [sec.heading, b])
          ),
        });
      }
      downloadBlobDirect(buildXlsxBlob(sheets), `${base}.xlsx`);
      return;
    }
    case 'csv': {
      const firstTable = (report.sections || []).find((s) => s.table?.headers?.length)?.table;
      const headers = firstTable?.headers || ['Section', 'Detail'];
      const rows =
        firstTable?.rows ||
        (report.sections || []).flatMap((sec) => (sec.bullets || []).map((b) => [sec.heading, b]));
      const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
      downloadBlobDirect(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
      return;
    }
    case 'json': {
      downloadBlobDirect(
        new Blob([JSON.stringify({ ...report, charts: mergedCharts }, null, 2)], { type: 'application/json;charset=utf-8' }),
        `${base}.json`
      );
      return;
    }
    case 'html': {
      const html = buildInteractiveHtmlReport(report, mergedCharts);
      downloadBlobDirect(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
      return;
    }
    case 'pdf':
    default: {
      const blob = buildAgentPdfBlob(report, { charts: mergedCharts });
      downloadBlobDirect(blob, `${base}.pdf`);
    }
  }
}

export function exportTableInFormat(spec: AgentCsvExportSpec, format: ExportFormat): void {
  const base = sanitizeFilenameBase(spec.filename || spec.title, 'financial-ledger');
  switch (format) {
    case 'xlsx': {
      downloadBlobDirect(
        buildXlsxBlob([{ name: spec.title.slice(0, 28) || 'Ledger', headers: spec.headers, rows: spec.rows }]),
        `${base}.xlsx`
      );
      return;
    }
    case 'json': {
      const objects = spec.rows.map((r) => {
        const obj: Record<string, string | number> = {};
        spec.headers.forEach((h, i) => {
          obj[h] = r[i] ?? '';
        });
        return obj;
      });
      downloadBlobDirect(new Blob([JSON.stringify({ title: spec.title, rows: objects }, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
      return;
    }
    case 'md': {
      const lines = [
        `# ${cleanReportLine(spec.title)}`,
        '',
        `| ${spec.headers.map(cleanReportLine).join(' | ')} |`,
        `| ${spec.headers.map(() => '---').join(' | ')} |`,
        ...spec.rows.map((r) => `| ${spec.headers.map((_, i) => cleanReportLine(r[i] ?? '')).join(' | ')} |`),
      ];
      downloadBlobDirect(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
      return;
    }
    case 'docx':
    case 'pdf':
    case 'html': {
      exportReportInFormat(
        {
          filename: base,
          title: spec.title,
          subtitle: `${spec.rows.length} Structured Rows`,
          generatedAt: new Date().toLocaleDateString(),
          sections: [{ heading: 'Data Breakdown', table: { headers: spec.headers, rows: spec.rows } }],
        },
        format
      );
      return;
    }
    case 'csv':
    default: {
      const csv =
        spec.csvContent && spec.csvContent.trim()
          ? spec.csvContent
          : [spec.headers.map(escapeCsvCell).join(','), ...spec.rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
      downloadBlobDirect(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
    }
  }
}

export function exportTransactionsInFormat(
  transactions: Transaction[],
  currencySymbol: string,
  format: ExportFormat,
  title = 'Expense Ledger'
): void {
  const headers = ['Date', 'Merchant', 'Category', `Amount (${currencySymbol})`, 'Method', 'Status', 'Notes'];
  const rows = transactions.map((t) => [
    t.date,
    t.merchant,
    t.category,
    Number(t.amount || 0),
    t.paymentMethod || 'CARD',
    t.status || 'completed',
    t.notes || '',
  ]);
  exportTableInFormat(
    {
      filename: `${sanitizeFilenameBase(title, 'expense-ledger')}.${format}`,
      title,
      headers,
      rows,
      csvContent: '',
    },
    format
  );
}

export function exportInvoiceInFormat(invoice: Invoice, format: ExportFormat): void {
  const base = sanitizeFilenameBase(`invoice-${invoice.invoiceNumber}-${invoice.clientName}`, 'invoice');
  const cur = invoice.currency || '$';
  const itemHeaders = ['Description', 'Quantity', `Unit Price (${cur})`, 'Tax %', `Total (${cur})`];
  const itemRows = (invoice.items || []).map((it) => [
    it.description,
    Number(it.quantity || 1),
    Number(it.unitPrice || 0),
    Number(it.taxPercent || 0),
    Number(it.total || 0),
  ]);

  switch (format) {
    case 'pdf': {
      downloadBlobDirect(buildInvoicePdfBlob(invoice), `${base}.pdf`);
      return;
    }
    case 'docx': {
      const blob = buildDocxBlob({
        title: `Invoice #${invoice.invoiceNumber}`,
        subtitle: `Issued ${invoice.date}${invoice.dueDate ? ` | Due ${invoice.dueDate}` : ''} | ${String(invoice.paymentStatus || 'unpaid').toUpperCase()}`,
        generatedAt: invoice.senderName || 'Workspace Billing',
        kpis: [
          { label: 'Client', value: invoice.clientName },
          { label: 'Subtotal', value: `${cur}${Number(invoice.subtotal || 0).toFixed(2)}` },
          { label: 'Tax Total', value: `${cur}${Number(invoice.taxTotal || 0).toFixed(2)}` },
          { label: 'Grand Total', value: `${cur}${Number(invoice.grandTotal || 0).toFixed(2)}`, delta: invoice.paymentStatus.toUpperCase() },
        ],
        sections: [
          {
            heading: 'Billing Details',
            bullets: [
              `From: ${invoice.senderName}${invoice.senderDetails ? ` — ${invoice.senderDetails}` : ''}`,
              `Bill To: ${invoice.clientName}${invoice.clientEmail ? ` (${invoice.clientEmail})` : ''}`,
              ...(invoice.notes ? [`Notes: ${invoice.notes}`] : []),
            ],
          },
          {
            heading: 'Line Items',
            table: { headers: itemHeaders, rows: itemRows },
          },
        ],
      });
      downloadBlobDirect(blob, `${base}.docx`);
      return;
    }
    case 'md': {
      const lines = [
        `# Invoice #${invoice.invoiceNumber}`,
        '',
        `- **From:** ${invoice.senderName}`,
        `- **Bill To:** ${invoice.clientName}${invoice.clientEmail ? ` (${invoice.clientEmail})` : ''}`,
        `- **Issued:** ${invoice.date}`,
        invoice.dueDate ? `- **Due:** ${invoice.dueDate}` : '',
        `- **Status:** ${String(invoice.paymentStatus || 'unpaid').toUpperCase()}`,
        '',
        '## Line Items',
        '',
        `| ${itemHeaders.join(' | ')} |`,
        `| ${itemHeaders.map(() => '---').join(' | ')} |`,
        ...itemRows.map((r) => `| ${r.join(' | ')} |`),
        '',
        `**Subtotal:** ${cur}${Number(invoice.subtotal || 0).toFixed(2)}  `,
        `**Tax:** ${cur}${Number(invoice.taxTotal || 0).toFixed(2)}  `,
        `**Grand Total:** ${cur}${Number(invoice.grandTotal || 0).toFixed(2)}`,
        invoice.notes ? `\n## Notes\n\n${invoice.notes}` : '',
      ].filter(Boolean);
      downloadBlobDirect(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
      return;
    }
    case 'xlsx': {
      const blob = buildXlsxBlob([
        {
          name: 'Summary',
          headers: ['Field', 'Value'],
          rows: [
            ['Invoice Number', invoice.invoiceNumber],
            ['Date', invoice.date],
            ['Due Date', invoice.dueDate || ''],
            ['From', invoice.senderName],
            ['Client', invoice.clientName],
            ['Status', invoice.paymentStatus],
            ['Subtotal', Number(invoice.subtotal || 0)],
            ['Tax Total', Number(invoice.taxTotal || 0)],
            ['Grand Total', Number(invoice.grandTotal || 0)],
          ],
        },
        { name: 'Line Items', headers: itemHeaders, rows: itemRows },
      ]);
      downloadBlobDirect(blob, `${base}.xlsx`);
      return;
    }
    case 'csv': {
      exportTableInFormat({ filename: `${base}.csv`, title: `Invoice ${invoice.invoiceNumber}`, headers: itemHeaders, rows: itemRows, csvContent: '' }, 'csv');
      return;
    }
    case 'json': {
      downloadBlobDirect(new Blob([JSON.stringify(invoice, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
      return;
    }
    case 'html': {
      exportReportInFormat(
        {
          filename: base,
          title: `Invoice #${invoice.invoiceNumber}`,
          subtitle: `Bill To: ${invoice.clientName} | Issued ${invoice.date}`,
          kpis: [
            { label: 'Subtotal', value: `${cur}${Number(invoice.subtotal || 0).toFixed(2)}` },
            { label: 'Tax', value: `${cur}${Number(invoice.taxTotal || 0).toFixed(2)}` },
            { label: 'Grand Total', value: `${cur}${Number(invoice.grandTotal || 0).toFixed(2)}`, delta: invoice.paymentStatus.toUpperCase() },
          ],
          sections: [{ heading: 'Itemized Services', table: { headers: itemHeaders, rows: itemRows } }],
        },
        'html'
      );
      return;
    }
    default: {
      downloadBlobDirect(buildInvoicePdfBlob(invoice), `${base}.pdf`);
    }
  }
}

async function exportSlidesViaPptxGen(slides: SlideItem[], deckTitle: string, base: string): Promise<void> {
  const mod = await import('pptxgenjs');
  const PptxGenJS = (mod as any).default || mod;
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = deckTitle || 'Executive Presentation';
  pptx.author = 'Executive Workspace';

  slides.forEach((s, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: '0D1322' };
    slide.addText(`SLIDE ${String(idx + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`, {
      x: 0.6,
      y: 0.4,
      w: 5,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: '818CF8',
    });
    slide.addText(cleanReportLine(s.title || `Slide ${idx + 1}`), {
      x: 0.6,
      y: 0.85,
      w: 11.8,
      h: 0.8,
      fontSize: 28,
      bold: true,
      color: 'FFFFFF',
    });
    if (s.subtitle) {
      slide.addText(cleanReportLine(s.subtitle), {
        x: 0.6,
        y: 1.65,
        w: 11.4,
        h: 0.45,
        fontSize: 14,
        color: '94A3B8',
      });
    }
    if (s.metricHighlight) {
      slide.addText(cleanReportLine(s.metricHighlight), {
        x: 0.6,
        y: 2.25,
        w: 4.4,
        h: 0.55,
        fontSize: 18,
        bold: true,
        color: '34D399',
        fill: { color: '162038' },
      });
    }
    const bulletLines = (s.bullets || []).map((b) => ({
      text: cleanReportLine(b),
      options: { bullet: true, breakLine: true },
    }));
    if (bulletLines.length > 0) {
      slide.addText(bulletLines as any, {
        x: 0.6,
        y: s.metricHighlight ? 3.05 : 2.35,
        w: 11.8,
        h: 3.6,
        fontSize: 15,
        color: 'E2E8F0',
        valign: 'top',
      });
    }
  });

  await pptx.writeFile({ fileName: `${base}.pptx` });
}

export async function exportSlidesInFormat(
  slides: SlideItem[],
  deckTitle: string,
  format: ExportFormat
): Promise<void> {
  const base = sanitizeFilenameBase(deckTitle, 'presentation-deck');
  switch (format) {
    case 'pptx': {
      await exportSlidesViaPptxGen(slides, deckTitle, base);
      return;
    }
    case 'html': {
      const html = buildInteractiveSlidesHtml(slides, deckTitle);
      downloadBlobDirect(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
      return;
    }
    case 'pdf': {
      downloadBlobDirect(buildSlidesPdfBlob(slides, deckTitle), `${base}.pdf`);
      return;
    }
    case 'docx': {
      const blob = buildDocxBlob({
        title: deckTitle || 'Executive Presentation',
        subtitle: `${slides.length} Slides`,
        generatedAt: new Date().toLocaleDateString(),
        sections: slides.map((s, idx) => ({
          heading: `${idx + 1}. ${s.title}`,
          summary: [s.subtitle, s.metricHighlight ? `Key Metric: ${s.metricHighlight}` : ''].filter(Boolean).join(' — '),
          bullets: s.bullets || [],
        })),
      });
      downloadBlobDirect(blob, `${base}.docx`);
      return;
    }
    case 'md': {
      const md = slides
        .map(
          (s, idx) =>
            `## Slide ${idx + 1}: ${s.title}\n${s.subtitle ? `_${s.subtitle}_\n` : ''}${s.metricHighlight ? `**Highlight:** ${s.metricHighlight}\n` : ''}\n${(s.bullets || []).map((b) => `- ${b}`).join('\n')}`
        )
        .join('\n\n---\n\n');
      downloadBlobDirect(new Blob([`# ${deckTitle}\n\n${md}`], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
      return;
    }
    case 'json': {
      downloadBlobDirect(new Blob([JSON.stringify({ title: deckTitle, slides }, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
      return;
    }
    default: {
      await exportSlidesViaPptxGen(slides, deckTitle, base);
    }
  }
}

export async function exportMindMapNodesInFormat(
  nodes: MindMapNode[],
  title: string,
  format: ExportFormat,
  svgEl?: SVGSVGElement | null
): Promise<void> {
  const base = sanitizeFilenameBase(title, 'mind-map');
  if ((format === 'png' || format === 'jpg' || format === 'svg') && svgEl) {
    await exportSvgElementAsFormat(svgEl, base, format, '#0B0F1A');
    return;
  }
  if (format === 'json') {
    downloadBlobDirect(new Blob([JSON.stringify({ title, nodes }, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
    return;
  }
  if (format === 'docx' || format === 'pdf' || format === 'html') {
    exportReportInFormat(
      {
        filename: base,
        title: title || 'Strategy Mind Map',
        subtitle: `${nodes.length} Connected Strategic Nodes`,
        generatedAt: new Date().toLocaleDateString(),
        sections: [
          {
            heading: 'Mind Map Structure',
            bullets: nodes.map((n) => `${n.label}${n.metricTag ? ` [${n.metricTag}]` : ''}${n.notes ? ` — ${n.notes}` : ''}`),
          },
        ],
      },
      format
    );
    return;
  }
  const mdLines = [
    `# ${title || 'Strategy Mind Map'}`,
    '',
    ...nodes.map((n) => `- **${n.label}**${n.metricTag ? ` (\`${n.metricTag}\`)` : ''}${n.notes ? `: ${n.notes}` : ''}`),
  ];
  downloadBlobDirect(new Blob([mdLines.join('\n')], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
}
