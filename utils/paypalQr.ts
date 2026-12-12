import QRCode from 'qrcode';

export interface ResolvePayPalUrlOptions {
  approveUrl?: string | null;
  orderId?: string | null;
  paypalEnvironment?: 'sandbox' | 'live' | string;
  paypalId?: string | null;
  amount?: number;
  currencyCode?: string;
  invoiceNumber?: string;
}

export function resolvePayPalCheckoutUrl(opts: ResolvePayPalUrlOptions): string {
  if (opts.approveUrl && String(opts.approveUrl).trim()) {
    return String(opts.approveUrl).trim();
  }
  if (opts.orderId && String(opts.orderId).trim()) {
    const host =
      opts.paypalEnvironment === 'live'
        ? 'https://www.paypal.com/checkoutnow'
        : 'https://www.sandbox.paypal.com/checkoutnow';
    return `${host}?token=${encodeURIComponent(String(opts.orderId).trim())}`;
  }

  const rawId = String(opts.paypalId || '').trim();
  if (!rawId) return '';
  if (/^https?:\/\//i.test(rawId)) return rawId;

  const numericAmount = Number(opts.amount) || 0;
  if (!rawId.includes('@')) {
    const handle = rawId.replace(/^@/, '');
    return numericAmount > 0
      ? `https://paypal.me/${encodeURIComponent(handle)}/${numericAmount.toFixed(2)}`
      : `https://paypal.me/${encodeURIComponent(handle)}`;
  }

  // Fallback web checkout URL directly addressed to the payee email when Orders v2 is pending/offline
  const curr = String(opts.currencyCode || 'USD').trim().toUpperCase();
  const params = new URLSearchParams({
    cmd: '_xclick',
    business: rawId,
    currency_code: curr,
    item_name: String(opts.invoiceNumber || 'Invoice Payment'),
  });
  if (numericAmount > 0) {
    params.set('amount', numericAmount.toFixed(2));
  }
  const baseHost =
    opts.paypalEnvironment === 'sandbox'
      ? 'https://www.sandbox.paypal.com/cgi-bin/webscr'
      : 'https://www.paypal.com/cgi-bin/webscr';
  return `${baseHost}?${params.toString()}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPayPalPShape(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  scale: number,
  fill: string
): void {
  // Stylized geometric PayPal "P" silhouette in a 24x28 local grid
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(5.2, 1.5);
  ctx.lineTo(14.5, 1.5);
  ctx.bezierCurveTo(19.6, 1.5, 22.0, 4.3, 21.1, 8.9);
  ctx.bezierCurveTo(20.1, 14.1, 16.4, 16.7, 11.2, 16.7);
  ctx.lineTo(8.3, 16.7);
  ctx.lineTo(6.6, 25.4);
  ctx.bezierCurveTo(6.5, 26.0, 6.0, 26.5, 5.3, 26.5);
  ctx.lineTo(1.7, 26.5);
  ctx.bezierCurveTo(1.1, 26.5, 0.7, 25.9, 0.8, 25.3);
  ctx.lineTo(4.2, 2.7);
  ctx.bezierCurveTo(4.3, 2.0, 4.7, 1.5, 5.2, 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export async function generatePayPalBrandedQr(
  payloadUrl: string,
  size = 320
): Promise<string> {
  const cleanUrl = String(payloadUrl || '').trim();
  if (!cleanUrl) return '';

  if (typeof document === 'undefined') {
    return QRCode.toDataURL(cleanUrl, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#18181B', light: '#FFFFFF' },
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  await QRCode.toCanvas(canvas, cleanUrl, {
    width: size,
    margin: 1,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#18181B',
      light: '#FFFFFF',
    },
  });

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas.toDataURL('image/png');
  }

  // Keep central cutout <= 24% of QR width so errorCorrectionLevel H stays reliably scannable
  const badgeSize = Math.round(size * 0.25);
  const bx = Math.round((size - badgeSize) / 2);
  const by = Math.round((size - badgeSize) / 2);
  const radius = Math.round(badgeSize * 0.26);

  // Crisp white quiet-zone plate + thin frame
  ctx.save();
  drawRoundedRectPath(ctx, bx, by, badgeSize, badgeSize, radius);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, size * 0.008);
  ctx.strokeStyle = '#E4E4E7';
  ctx.stroke();

  // Subtle tinted inner square behind the overlapping PayPal "P" monogram
  const inset = Math.round(badgeSize * 0.1);
  drawRoundedRectPath(
    ctx,
    bx + inset,
    by + inset,
    badgeSize - inset * 2,
    badgeSize - inset * 2,
    Math.max(4, radius - inset)
  );
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();

  // Draw overlapping two-tone PayPal "P" mark centered in the plate
  const markScale = (badgeSize * 0.56) / 28;
  const centerX = bx + badgeSize * 0.26;
  const centerY = by + badgeSize * 0.21;

  // Back navy P
  drawPayPalPShape(ctx, centerX, centerY, markScale, '#003087');
  // Front sky-blue P offset down-right
  drawPayPalPShape(
    ctx,
    centerX + 3.4 * markScale,
    centerY + 3.1 * markScale,
    markScale * 0.9,
    '#0079C1'
  );
  // Subtle deep indigo overlap blend on upper stem
  ctx.globalAlpha = 0.22;
  drawPayPalPShape(ctx, centerX, centerY, markScale, '#001C64');
  ctx.restore();

  return canvas.toDataURL('image/png');
}
