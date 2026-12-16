import { AgentChartSpec, AgentPdfReportSpec, Invoice, SlideItem } from '../types';
import { cleanReportLine } from './textClean';

function sanitizePdfAscii(raw: unknown): string {
  return cleanReportLine(raw)
    .replace(/₹/g, 'INR ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    .replace(/¥/g, 'JPY ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '-')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/→/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\*/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = sanitizePdfAscii(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
      }
      continue;
    }
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        current = '';
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function encodeAsciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

class PdfPageCanvas {
  private pages: string[][] = [[]];
  private pageIndex = 0;
  public cursorY = 742;
  private readonly pageWidth = 612;
  private readonly pageHeight = 792;
  private readonly marginLeft = 42;
  private readonly marginRight = 42;
  private readonly bottomLimit = 58;
  private readonly headerLabel: string;

  constructor(headerLabel = 'FINANCIAL REPORT') {
    this.headerLabel = sanitizePdfAscii(headerLabel).slice(0, 48).toUpperCase() || 'FINANCIAL REPORT';
  }

  get contentWidth(): number {
    return this.pageWidth - this.marginLeft - this.marginRight;
  }

  get totalPages(): number {
    return this.pages.length;
  }

  ensureSpace(requiredPt: number): void {
    if (this.cursorY - requiredPt < this.bottomLimit) {
      this.newPage();
    }
  }

  newPage(): void {
    this.pages.push([]);
    this.pageIndex = this.pages.length - 1;
    this.cursorY = this.pageHeight - 54;
    this.drawRect(0, this.pageHeight - 30, this.pageWidth, 30, '0.965 0.969 0.980');
    this.drawRect(0, this.pageHeight - 30, 5, 30, '0.24 0.34 0.88');
    this.drawLine(0, this.pageHeight - 30, this.pageWidth, this.pageHeight - 30, '0.88 0.89 0.93', 0.75);
    this.drawText(this.marginLeft, this.pageHeight - 19, `${this.headerLabel}  |  CONTINUED`, 8, 'F2', '0.32 0.35 0.42');
  }

  private pushOp(op: string): void {
    this.pages[this.pageIndex].push(op);
  }

  drawRect(x: number, y: number, w: number, h: number, fillRgb: string, strokeRgb?: string, lineWidth = 0.75): void {
    const ops = [
      'q',
      `${fillRgb} rg`,
      ...(strokeRgb
        ? [`${strokeRgb} RG`, `${lineWidth} w`, `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`]
        : [`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`]),
      'Q',
    ];
    this.pushOp(ops.join('\n'));
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, strokeRgb = '0.88 0.88 0.88', lineWidth = 0.75): void {
    this.pushOp(
      `q\n${strokeRgb} RG\n${lineWidth.toFixed(2)} w\n${x1.toFixed(2)} ${y1.toFixed(2)} m\n${x2.toFixed(2)} ${y2.toFixed(2)} l\nS\nQ`
    );
  }

  drawText(
    x: number,
    y: number,
    text: string,
    fontSize: number,
    fontKey: 'F1' | 'F2' | 'F3' = 'F1',
    rgb = '0.07 0.07 0.09'
  ): void {
    const safe = escapePdfText(sanitizePdfAscii(text));
    if (!safe) return;
    this.pushOp(`BT\n/${fontKey} ${fontSize} Tf\n${rgb} rg\n1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm\n(${safe}) Tj\nET`);
  }

  drawHeaderBanner(title: string, subtitle?: string, generatedAt?: string, eyebrow = 'EXECUTIVE FINANCIAL BRIEF'): void {
    this.drawRect(0, this.pageHeight - 114, this.pageWidth, 114, '0.060 0.070 0.105');
    this.drawRect(0, this.pageHeight - 114, this.pageWidth, 3.5, '0.31 0.44 0.96');
    this.drawText(this.marginLeft, this.pageHeight - 32, eyebrow, 8.2, 'F3', '0.58 0.68 0.98');

    const titleLines = wrapText(title || 'Financial Report', 52).slice(0, 2);
    let y = this.pageHeight - 54;
    for (const line of titleLines) {
      this.drawText(this.marginLeft, y, line, 17.5, 'F2', '1 1 1');
      y -= 21;
    }

    const cleanSub = sanitizePdfAscii(subtitle || '');
    const cleanDate = sanitizePdfAscii(generatedAt || '');
    const subText = cleanSub
      ? `${cleanSub}${cleanDate ? `   |   ${cleanDate}` : ''}`
      : cleanDate
      ? `Prepared ${cleanDate}`
      : 'Financial Performance & Analytical Overview';
    this.drawText(this.marginLeft, this.pageHeight - 98, subText.slice(0, 96), 8.8, 'F1', '0.76 0.80 0.88');

    this.cursorY = this.pageHeight - 134;
  }

  drawKpiRow(kpis: Array<{ label: string; value: string; delta?: string }>): void {
    const items = kpis.slice(0, 4);
    if (items.length === 0) return;
    this.ensureSpace(72);
    const gap = 10;
    const cardW = (this.contentWidth - gap * (items.length - 1)) / items.length;
    const cardH = 58;
    const yTop = this.cursorY;

    items.forEach((kpi, idx) => {
      const x = this.marginLeft + idx * (cardW + gap);
      this.drawRect(x, yTop - cardH, cardW, cardH, '0.974 0.977 0.986', '0.86 0.88 0.92', 0.75);
      this.drawRect(x, yTop - 3, cardW, 3, idx === 0 ? '0.24 0.38 0.92' : idx === 1 ? '0.07 0.62 0.46' : '0.36 0.41 0.52');
      const labelSafe = sanitizePdfAscii(kpi.label).slice(0, 21).toUpperCase();
      const valueSafe = sanitizePdfAscii(kpi.value).slice(0, 18);
      this.drawText(x + 10, yTop - 18, labelSafe, 7.2, 'F3', '0.40 0.43 0.49');
      this.drawText(x + 10, yTop - 37, valueSafe, 13.5, 'F2', '0.07 0.08 0.12');
      if (kpi.delta) {
        this.drawText(x + 10, yTop - 50, sanitizePdfAscii(kpi.delta).slice(0, 22), 7.4, 'F1', '0.08 0.52 0.39');
      }
    });

    this.cursorY = yTop - cardH - 18;
  }

  drawVisualChart(chart: AgentChartSpec): void {
    const rows = (chart.data || []).slice(0, 7);
    if (rows.length === 0) return;
    const blockH = 44 + rows.length * 20;
    this.ensureSpace(blockH + 14);

    const yTop = this.cursorY;
    this.drawRect(this.marginLeft, yTop - blockH, this.contentWidth, blockH, '0.985 0.987 0.992', '0.87 0.89 0.93', 0.75);
    this.drawText(this.marginLeft + 12, yTop - 17, sanitizePdfAscii(chart.title).slice(0, 68), 10.5, 'F2', '0.09 0.11 0.16');
    if (chart.subtitle) {
      this.drawText(this.marginLeft + 12, yTop - 29, sanitizePdfAscii(chart.subtitle).slice(0, 82), 8, 'F1', '0.44 0.47 0.54');
    }

    const maxVal = Math.max(1, ...rows.map((r) => Math.abs(Number(r.value) || 0)));
    const labelW = 132;
    const valueW = 74;
    const barTrackW = this.contentWidth - labelW - valueW - 28;
    const palette = ['0.24 0.38 0.92', '0.07 0.62 0.46', '0.05 0.56 0.80', '0.82 0.49 0.08', '0.80 0.25 0.38', '0.42 0.31 0.84'];
    const cur = chart.currencySymbol ? sanitizePdfAscii(chart.currencySymbol) : '';

    let rowY = yTop - 46;
    rows.forEach((item, idx) => {
      const val = Number(item.value) || 0;
      const pct = Math.max(0.03, Math.min(1, Math.abs(val) / maxVal));
      const barW = barTrackW * pct;
      const barX = this.marginLeft + labelW + 12;

      this.drawText(this.marginLeft + 12, rowY, sanitizePdfAscii(item.label).slice(0, 22), 8.2, 'F1', '0.18 0.20 0.26');
      this.drawRect(barX, rowY - 2, barTrackW, 10, '0.92 0.93 0.96');
      this.drawRect(barX, rowY - 2, barW, 10, palette[idx % palette.length]);

      const formattedVal = `${cur}${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
      this.drawText(barX + barTrackW + 8, rowY, formattedVal.slice(0, 14), 8.2, 'F2', '0.12 0.14 0.19');
      rowY -= 20;
    });

    this.cursorY = yTop - blockH - 16;
  }

  drawSectionHeading(heading: string): void {
    this.ensureSpace(40);
    this.drawRect(this.marginLeft, this.cursorY - 2, 3.5, 13, '0.24 0.38 0.92');
    this.drawText(this.marginLeft + 10, this.cursorY, sanitizePdfAscii(heading).slice(0, 74), 12, 'F2', '0.08 0.09 0.13');
    this.drawLine(this.marginLeft, this.cursorY - 7, this.pageWidth - this.marginRight, this.cursorY - 7, '0.86 0.88 0.92', 0.85);
    this.cursorY -= 22;
  }

  drawCalloutParagraph(summary: string): void {
    const lines = wrapText(summary, 82);
    if (!lines.length) return;
    const boxH = lines.length * 13.5 + 16;
    this.ensureSpace(boxH + 8);
    this.drawRect(this.marginLeft, this.cursorY - boxH + 10, this.contentWidth, boxH, '0.968 0.975 0.994', '0.84 0.88 0.96', 0.7);
    let y = this.cursorY - 3;
    for (const line of lines) {
      this.drawText(this.marginLeft + 10, y, line, 9.2, 'F1', '0.18 0.21 0.28');
      y -= 13.5;
    }
    this.cursorY -= boxH + 6;
  }

  drawBullets(bullets: string[]): void {
    for (const bullet of bullets) {
      const lines = wrapText(bullet, 82);
      if (lines.length === 0) continue;
      this.ensureSpace(lines.length * 14 + 6);
      lines.forEach((line, i) => {
        const prefix = i === 0 ? '-  ' : '   ';
        this.drawText(this.marginLeft + 4, this.cursorY, `${prefix}${line}`, 9.4, 'F1', '0.18 0.21 0.26');
        this.cursorY -= 13.5;
      });
      this.cursorY -= 3.5;
    }
    this.cursorY -= 6;
  }

  drawTable(headers: string[], rows: Array<Array<string | number>>): void {
    if (!headers.length) return;
    const colCount = Math.min(headers.length, 6);
    const activeHeaders = headers.slice(0, colCount);
    const colW = this.contentWidth / colCount;
    const maxCellChars = Math.max(8, Math.floor((colW - 10) / 5.1));

    const drawHeaderRow = () => {
      this.ensureSpace(44);
      this.drawRect(this.marginLeft, this.cursorY - 21, this.contentWidth, 21, '0.11 0.13 0.19', '0.11 0.13 0.19', 0.75);
      activeHeaders.forEach((h, idx) => {
        const text = sanitizePdfAscii(h).slice(0, maxCellChars).toUpperCase();
        this.drawText(this.marginLeft + idx * colW + 6, this.cursorY - 14, text, 7.4, 'F2', '0.96 0.97 0.99');
      });
      this.cursorY -= 21;
    };

    drawHeaderRow();

    rows.slice(0, 80).forEach((row, rIdx) => {
      if (this.cursorY - 22 < this.bottomLimit) {
        this.newPage();
        drawHeaderRow();
      }
      const rowBg = rIdx % 2 === 1 ? '0.976 0.980 0.988' : '1 1 1';
      this.drawRect(this.marginLeft, this.cursorY - 19, this.contentWidth, 19, rowBg, '0.90 0.91 0.94', 0.5);
      for (let c = 0; c < colCount; c++) {
        const raw = row[c] !== undefined ? row[c] : '';
        const text = sanitizePdfAscii(raw).slice(0, maxCellChars);
        this.drawText(this.marginLeft + c * colW + 6, this.cursorY - 13, text, 8.4, c === 0 ? 'F2' : 'F1', '0.13 0.15 0.21');
      }
      this.cursorY -= 19;
    });

    this.cursorY -= 14;
  }

  buildPdfBytes(watermarked = false, footerCaption = 'Confidential Executive Document'): Uint8Array {
    const pageCount = this.pages.length;
    this.pages.forEach((ops, idx) => {
      if (watermarked) {
        ops.push(
          `q\n0.88 0.89 0.93 rg\nBT\n/F2 34 Tf\n0.707 0.707 -0.707 0.707 148.00 280.00 Tm\n(PREVIEW - UPGRADE FOR CLEAN EXPORT) Tj\nET\nQ`
        );
      }

      ops.push(`q\n0.87 0.88 0.92 RG\n0.6 w\n${this.marginLeft} 40 m\n${this.pageWidth - this.marginRight} 40 l\nS\nQ`);
      const footerLeft = watermarked
        ? 'Preview Watermark (Free 5-Run Limit Reached)  |  Upgrade for Clean Exports'
        : footerCaption;
      const footerRight = `Page ${idx + 1} of ${pageCount}`;
      ops.push(`BT\n/F3 7.5 Tf\n0.46 0.49 0.55 rg\n1 0 0 1 ${this.marginLeft} 26 Tm\n(${escapePdfText(footerLeft)}) Tj\nET`);
      ops.push(`BT\n/F3 7.5 Tf\n0.46 0.49 0.55 rg\n1 0 0 1 ${this.pageWidth - this.marginRight - 56} 26 Tm\n(${escapePdfText(footerRight)}) Tj\nET`);
    });

    const objects: string[] = [];
    const pageObjectIds: number[] = [];

    for (let i = 0; i < pageCount; i++) {
      pageObjectIds.push(6 + i * 2);
    }

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`);
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n');

    for (let i = 0; i < pageCount; i++) {
      const pageObjId = 6 + i * 2;
      const contentObjId = 7 + i * 2;
      const stream = this.pages[i].join('\n');
      objects.push(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageWidth} ${this.pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
      );
    }

    const header = '%PDF-1.4\n';
    const chunks: string[] = [header];
    const offsets: number[] = [0];
    let byteCursor = header.length;

    for (const objStr of objects) {
      offsets.push(byteCursor);
      chunks.push(objStr);
      byteCursor += objStr.length;
    }

    const xrefStart = byteCursor;
    const totalObjs = objects.length + 1;
    let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

    return encodeAsciiBytes(chunks.join('') + xref + trailer);
  }
}

export function buildAgentPdfBlob(
  report: AgentPdfReportSpec,
  options?: { watermarked?: boolean; charts?: AgentChartSpec[] }
): Blob {
  const isWatermarked = Boolean(options?.watermarked ?? report.watermarked);
  const canvas = new PdfPageCanvas(report.title || 'FINANCIAL REPORT');
  canvas.drawHeaderBanner(report.title, report.subtitle, report.generatedAt);

  if (report.kpis && report.kpis.length > 0) {
    canvas.drawKpiRow(report.kpis);
  }

  const charts = options?.charts || report.charts || [];
  for (const chart of charts.slice(0, 3)) {
    canvas.drawVisualChart(chart);
  }

  for (const section of report.sections || []) {
    canvas.drawSectionHeading(section.heading);
    if (section.summary) {
      canvas.drawCalloutParagraph(section.summary);
    }
    if (section.bullets && section.bullets.length > 0) {
      canvas.drawBullets(section.bullets);
    }
    if (section.table && section.table.headers?.length > 0) {
      canvas.drawTable(section.table.headers, section.table.rows || []);
    }
  }

  const pdfBytes = canvas.buildPdfBytes(isWatermarked, 'Executive Financial Intelligence Report');
  const buffer = new ArrayBuffer(pdfBytes.byteLength);
  new Uint8Array(buffer).set(pdfBytes);
  return new Blob([buffer], { type: 'application/pdf' });
}

export function buildInvoicePdfBlob(invoice: Invoice): Blob {
  const canvas = new PdfPageCanvas(`INVOICE ${invoice.invoiceNumber}`);
  const statusLabel = String(invoice.paymentStatus || 'unpaid').toUpperCase();
  canvas.drawHeaderBanner(
    `Invoice #${invoice.invoiceNumber}`,
    `Issued ${invoice.date}${invoice.dueDate ? `  |  Due ${invoice.dueDate}` : ''}  |  Status: ${statusLabel}`,
    invoice.senderName || 'Workspace Billing',
    `${invoice.industry || 'SERVICES'} BILLING STATEMENT`
  );

  const cur = invoice.currency || '$';
  canvas.drawKpiRow([
    { label: 'Client', value: invoice.clientName || 'Client' },
    { label: 'Subtotal', value: `${cur}${Number(invoice.subtotal || 0).toFixed(2)}` },
    { label: 'Tax Total', value: `${cur}${Number(invoice.taxTotal || 0).toFixed(2)}` },
    { label: 'Total Due', value: `${cur}${Number(invoice.grandTotal || 0).toFixed(2)}`, delta: statusLabel },
  ]);

  canvas.drawSectionHeading('Billing Parties & Terms');
  const partyBullets: string[] = [
    `From: ${invoice.senderName || 'Workspace Billing'}${invoice.senderDetails ? ` — ${invoice.senderDetails}` : ''}`,
    `Bill To: ${invoice.clientName || 'Client'}${invoice.clientEmail ? ` (${invoice.clientEmail})` : ''}${invoice.clientDetails ? ` — ${invoice.clientDetails}` : ''}`,
  ];
  if (invoice.senderTaxId) partyBullets.push(`Sender Tax / GST ID: ${invoice.senderTaxId}`);
  if (invoice.clientTaxId) partyBullets.push(`Client Tax / GST ID: ${invoice.clientTaxId}`);
  if (invoice.upiId) partyBullets.push(`UPI Payment ID: ${invoice.upiId}`);
  if (invoice.paypalId) partyBullets.push(`PayPal Reference: ${invoice.paypalId}`);
  canvas.drawBullets(partyBullets);

  canvas.drawSectionHeading('Itemized Breakdown');
  canvas.drawTable(
    ['Description', 'Qty', 'Unit Price', 'Tax %', 'Line Total'],
    (invoice.items || []).map((item) => [
      item.description || 'Service Item',
      String(item.quantity ?? 1),
      `${cur}${Number(item.unitPrice || 0).toFixed(2)}`,
      `${Number(item.taxPercent || 0).toFixed(1)}%`,
      `${cur}${Number(item.total || 0).toFixed(2)}`,
    ])
  );

  if (invoice.notes) {
    canvas.drawSectionHeading('Notes & Payment Instructions');
    canvas.drawCalloutParagraph(invoice.notes);
  }

  const pdfBytes = canvas.buildPdfBytes(false, `Invoice ${invoice.invoiceNumber} — ${invoice.clientName}`);
  const buffer = new ArrayBuffer(pdfBytes.byteLength);
  new Uint8Array(buffer).set(pdfBytes);
  return new Blob([buffer], { type: 'application/pdf' });
}

export function buildSlidesPdfBlob(slides: SlideItem[], deckTitle: string): Blob {
  const report: AgentPdfReportSpec = {
    filename: `${deckTitle || 'presentation-deck'}.pdf`,
    title: deckTitle || 'Executive Presentation Deck',
    subtitle: `${slides.length} Slides — Boardroom Ready Summary`,
    generatedAt: new Date().toLocaleDateString(),
    kpis: slides
      .filter((s) => s.metricHighlight)
      .slice(0, 4)
      .map((s) => ({ label: s.title.slice(0, 22), value: String(s.metricHighlight) })),
    charts: slides
      .filter((s) => Array.isArray(s.chartBars) && s.chartBars.length > 0)
      .slice(0, 2)
      .map((s, idx) => ({
        id: `slide-chart-${idx}`,
        title: s.title,
        subtitle: s.subtitle,
        chartType: 'bar' as const,
        data: (s.chartBars || []).map((b) => ({ label: b.label, value: Number(b.value) || 0 })),
      })),
    sections: slides.map((s, idx) => ({
      heading: `${idx + 1}. ${s.title}`,
      summary: s.subtitle,
      bullets: s.bullets || [],
    })),
  };
  return buildAgentPdfBlob(report);
}

export function downloadBlobDirect(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

export function downloadAgentPdfReport(
  report: AgentPdfReportSpec,
  options?: { watermarked?: boolean; charts?: AgentChartSpec[] }
): void {
  const blob = buildAgentPdfBlob(report, options);
  const safeName = (report.filename || 'executive-financial-report.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
  downloadBlobDirect(blob, finalName);
}

export function downloadInvoicePdfDirect(invoice: Invoice): void {
  const blob = buildInvoicePdfBlob(invoice);
  const safeInv = (invoice.invoiceNumber || 'invoice').replace(/[^a-zA-Z0-9._-]/g, '_');
  downloadBlobDirect(blob, `${safeInv}.pdf`);
}
