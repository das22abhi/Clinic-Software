import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import type { LabSampleRecord } from '../types/clinic';

// Full Code128 Subset B encoding table (values 0..106)
// Each pattern string specifies alternating bar/space widths (e.g. '212222')
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const STOP_CODE = 106;

/**
 * Encodes printable ASCII text (chars 32..126) into an array of module widths
 * representing bars (even indices) and spaces (odd indices) for Code 128B.
 */
export function encodeCode128B(rawText: string): number[] {
  const clean = (rawText || 'SMP-0000')
    .replace(/[^\x20-\x7e]/g, '-')
    .slice(0, 40);

  const codes: number[] = [START_B];
  let checksum = START_B;

  for (let i = 0; i < clean.length; i++) {
    const val = clean.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const modules: number[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j++) {
      modules.push(parseInt(pattern[j], 10));
    }
  }
  return modules;
}

/**
 * Returns crisp SVG bar rectangles for React / print rendering of a Code 128B barcode.
 */
export function buildCode128SvgData(text: string): {
  totalWidth: number;
  bars: Array<{ x: number; w: number }>;
} {
  const modules = encodeCode128B(text);
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4; // quiet zone left
  for (let i = 0; i < modules.length; i++) {
    const w = modules[i];
    if (i % 2 === 0) {
      bars.push({ x: cursor, w });
    }
    cursor += w;
  }
  return { totalWidth: cursor + 4, bars };
}

/**
 * Generates an ISO/IEC 18004 scannable QR code PNG data URL using `qrcode`.
 */
export async function generateQrDataUrl(payload: string, sizePx = 160): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: sizePx,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

/**
 * Renders a Code 128B barcode directly into a jsPDF document (vector crisp).
 */
export function drawCode128OnJsPdf(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  widthMm: number,
  heightMm: number,
): void {
  const { totalWidth, bars } = buildCode128SvgData(text);
  const unitMm = widthMm / totalWidth;
  doc.setFillColor(15, 23, 42);
  for (const bar of bars) {
    doc.rect(x + bar.x * unitMm, y, bar.w * unitMm, heightMm, 'F');
  }
}

/**
 * Generates & downloads a 75mm x 50mm thermal-ready PDF specimen barcode + QR label.
 */
export async function downloadSampleLabelPdf(sample: LabSampleRecord): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [75, 50],
    compress: true,
  });

  // Header strip
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 75, 7, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(sample.organizationName.slice(0, 32), 3, 4.7);
  doc.setFont('courier', 'bold');
  doc.text(sample.sampleCode, 72, 4.7, { align: 'right' });

  // Patient & Specimen details
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(sample.patientName.slice(0, 26), 3, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `UHID: ${sample.patientUhid} · ${sample.patientAge}y ${sample.patientGender} · Ord: ${sample.orderNumber}`,
    3,
    16,
  );
  doc.text(
    `Specimen: ${sample.sampleType} · Tests: ${sample.testNames.slice(0, 2).join(', ')}`.slice(0, 48),
    3,
    19.8,
  );
  doc.text(
    `Collected: ${sample.collectedAt ? sample.collectedAt.slice(0, 16).replace('T', ' ') : 'Pending'} · ${sample.collectedByName || 'Phlebotomy'}`,
    3,
    23.4,
  );

  // Code128 Barcode bottom-left
  drawCode128OnJsPdf(doc, sample.barcodeValue, 3, 26, 48, 15);
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(sample.barcodeValue, 27, 45.2, { align: 'center' });

  // QR Code bottom-right
  try {
    const qrUrl = await generateQrDataUrl(sample.qrPayload, 140);
    doc.addImage(qrUrl, 'PNG', 54.5, 26, 17.5, 17.5, undefined, 'FAST');
  } catch {
    // Graceful skip if canvas unavailable
  }

  const safeCode = sample.sampleCode.replace(/[^A-Za-z0-9_-]/g, '_');
  doc.save(`Label_${safeCode}.pdf`);
}
