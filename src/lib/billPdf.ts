import { jsPDF } from 'jspdf';
import { getDefaultDocumentTemplate } from './clinicService';
import {
  getJsPdfImageFormat,
  isSafeRasterDataUrl,
  type TemplateAssetBundle,
} from './templateAssets';
import type {
  BillRecord,
  ClinicSettingsRecord,
  DocumentTemplateConfig,
} from '../types/clinic';

export interface BillDocumentData {
  bill: BillRecord;
  clinicSettings: ClinicSettingsRecord;
  template?: DocumentTemplateConfig;
  assets?: TemplateAssetBundle;
}

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

function safeHex(val: string | undefined, fallback: string): string {
  return val && HEX_PATTERN.test(val) ? val : fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = safeHex(hex, '#3f6ebc').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveTemplate(data: BillDocumentData): DocumentTemplateConfig {
  return data.template || getDefaultDocumentTemplate('bill');
}

function formatMoneyHtml(amount: number, symbol: string): string {
  const safeAmt = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safeAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Standard Helvetica in jsPDF does not encode non-Latin currency glyphs like ₹;
 * map ₹ cleanly to "Rs. " for crisp vector PDF output while preserving ASCII symbols.
 */
function formatMoneyPdf(amount: number, symbol: string): string {
  const safeAmt = Number.isFinite(amount) ? amount : 0;
  const pdfSym = symbol === '₹' ? 'Rs. ' : symbol.replace(/[^\x20-\x7E]/g, '') || 'Rs. ';
  return `${pdfSym}${safeAmt.toFixed(2)}`;
}

function formatPaymentMethod(method: BillRecord['paymentMethod']): string {
  switch (method) {
    case 'upi':
      return 'UPI';
    case 'card':
      return 'Card';
    case 'insurance':
      return 'Insurance';
    case 'bank':
      return 'Bank Transfer';
    default:
      return 'Cash';
  }
}

/**
 * Generates and downloads an exact A4/A5 vector PDF invoice/bill honoring
 * the Admin's active saved Bills Format & uploaded letterhead/logo assets.
 */
export function downloadBillPdf(data: BillDocumentData): void {
  const { bill, clinicSettings } = data;
  const tpl = resolveTemplate(data);
  const assets = data.assets;

  const isA5 = tpl.paperSize === 'A5';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4',
    compress: true,
  });

  const pageW = isA5 ? 148 : 210;
  const pageH = isA5 ? 210 : 297;
  const scale = isA5 ? 0.78 : 1;

  const primaryHex = safeHex(tpl.primaryColor, '#3f6ebc');
  const accentHex = safeHex(tpl.accentColor, '#171b2d');
  const primaryRgb = hexToRgb(primaryHex);
  const accentRgb = hexToRgb(accentHex);

  const clinicName = clinicSettings.clinicName || 'Clinic Script Studio';
  const docTitle = tpl.headerTitle.trim() || 'TAX INVOICE / CLINIC BILL';
  const docSubtitle =
    tpl.headerSubtitle.trim() ||
    clinicSettings.senderLabel ||
    'Outpatient Consultation & Diagnostic Services';
  const currency = tpl.currencySymbol.trim() || '₹';
  const taxLabel = tpl.taxLabel.trim() || 'GST';
  const footerPrimaryLabel = tpl.footerPrimaryLabel.trim() || 'Clinic Address';
  const footerSecondaryLabel = tpl.footerSecondaryLabel.trim() || 'Billing Desk';
  const appointmentCallout =
    tpl.appointmentCallout.trim() ||
    (clinicSettings.phone
      ? `Billing & Appointments Helpline: ${clinicSettings.phone}`
      : `${clinicName} — Official Billing Receipt`);

  const hasBg = isSafeRasterDataUrl(assets?.backgroundDataUrl);
  const hasLogo = isSafeRasterDataUrl(assets?.logoDataUrl);

  const isCustomLetterhead = tpl.preset === 'custom-letterhead';
  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';

  const contentLeft = isCustomLetterhead
    ? Math.max(8, Math.min(pageW - 60, tpl.marginLeftMm))
    : isClassic
      ? isA5
        ? 22
        : 28
      : isExecutive
        ? 18
        : isCompact
          ? 12
          : 15;
  const contentRight = isCustomLetterhead
    ? Math.max(contentLeft + 50, pageW - Math.max(8, tpl.marginRightMm))
    : isExecutive
      ? pageW - 18
      : isCompact
        ? pageW - 12
        : pageW - 15;
  const contentWidth = contentRight - contentLeft;

  const footerH = isA5 ? 15 : 18;
  const footerY = pageH - footerH;
  const maxBodyY = isCustomLetterhead
    ? pageH - Math.max(18, tpl.marginBottomMm)
    : (tpl.showFooterBand ? footerY : pageH - 12) - 18;

  const drawChrome = () => {
    if (hasBg && assets?.backgroundDataUrl) {
      try {
        doc.addImage(
          assets.backgroundDataUrl,
          getJsPdfImageFormat(assets.backgroundDataUrl),
          0,
          0,
          pageW,
          pageH,
          undefined,
          'FAST',
        );
        if (tpl.backgroundOpacity < 98) {
          const GStateCtor = (doc as unknown as { GState?: new (opts: { opacity: number }) => unknown }).GState;
          if (GStateCtor && typeof doc.setGState === 'function') {
            const washOpacity = Math.max(0, Math.min(0.95, 1 - tpl.backgroundOpacity / 100));
            doc.setGState(new GStateCtor({ opacity: washOpacity }));
            doc.setFillColor(255, 255, 255);
            doc.rect(0, 0, pageW, pageH, 'F');
            doc.setGState(new GStateCtor({ opacity: 1 }));
          }
        }
      } catch {
        // Ignore
      }
    }

    if (isCustomLetterhead) {
      if (hasLogo && assets?.logoDataUrl && !hasBg) {
        try {
          doc.addImage(
            assets.logoDataUrl,
            getJsPdfImageFormat(assets.logoDataUrl),
            contentRight - 22,
            Math.max(8, tpl.marginTopMm - 14),
            22,
            11,
            undefined,
            'FAST',
          );
        } catch {
          // Ignore
        }
      }
      return;
    }

    if (isClassic) {
      if (tpl.showLeftStripe) {
        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(0, 0, isA5 ? 10 : 14, pageH, 'F');
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(isA5 ? 10 : 14, 0, 2.5, pageH, 'F');
      }
      let titleX = contentLeft;
      if (hasLogo && assets?.logoDataUrl) {
        try {
          const sz = isA5 ? 13 : 16;
          doc.addImage(
            assets.logoDataUrl,
            getJsPdfImageFormat(assets.logoDataUrl),
            contentLeft,
            13,
            sz,
            sz,
            undefined,
            'FAST',
          );
          titleX += sz + 4;
        } catch {
          // Ignore
        }
      }
      doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15 * scale);
      doc.text(clinicName.toUpperCase(), titleX, 20);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(docSubtitle, titleX, 25.5);

      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.5 * scale);
      doc.text(docTitle, contentRight, 20, { align: 'right' });
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.5 * scale);
      doc.setTextColor(17, 24, 39);
      doc.text(`Bill #: ${bill.billNumber}`, contentRight, 26, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(`Date: ${bill.billDate}`, contentRight, 30.5, { align: 'right' });

      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setLineWidth(0.5);
      doc.line(contentLeft, 34, contentRight, 34);
    } else if (isModern) {
      const headerH = isA5 ? 28 : 34;
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.rect(0, 0, pageW, headerH, 'F');
      doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.rect(0, headerH, pageW, 2.2, 'F');

      let leftX = contentLeft;
      if (hasLogo && assets?.logoDataUrl) {
        try {
          const sz = isA5 ? 14 : 18;
          doc.addImage(
            assets.logoDataUrl,
            getJsPdfImageFormat(assets.logoDataUrl),
            contentLeft,
            (headerH - sz) / 2,
            sz,
            sz,
            undefined,
            'FAST',
          );
          leftX += sz + 4;
        } catch {
          // Ignore
        }
      }
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14 * scale);
      doc.text(clinicName, leftX, isA5 ? 12 : 15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2 * scale);
      doc.text(docSubtitle, leftX, isA5 ? 18 : 22);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5 * scale);
      doc.text(docTitle, contentRight, isA5 ? 12 : 15, { align: 'right' });
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.5 * scale);
      doc.text(`${bill.billNumber} | ${bill.billDate}`, contentRight, isA5 ? 19 : 23, {
        align: 'right',
      });
    } else if (isExecutive) {
      doc.setDrawColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.setLineWidth(1.0);
      doc.rect(8, 8, pageW - 16, pageH - 16);
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setLineWidth(0.35);
      doc.rect(10.5, 10.5, pageW - 21, pageH - 21);

      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setFont('times', 'bold');
      doc.setFontSize(14 * scale);
      doc.text(clinicName.toUpperCase(), pageW / 2, 19, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(`${docTitle}  ·  ${bill.billNumber}  ·  ${bill.billDate}`, pageW / 2, 25, {
        align: 'center',
      });
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.line(contentLeft, 29, contentRight, 29);
    } else if (isCompact) {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.rect(0, 0, pageW, 3.5, 'F');
      doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.5 * scale);
      doc.text(clinicName, contentLeft, 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(docTitle, contentLeft, 17);
      doc.setFont('courier', 'bold');
      doc.text(`${bill.billNumber} · ${bill.billDate}`, contentRight, 12, { align: 'right' });
      doc.setDrawColor(209, 213, 219);
      doc.line(contentLeft, 21, contentRight, 21);
    }

    if (tpl.showFooterBand) {
      if (isClassic || isModern) {
        doc.setFillColor(isClassic ? primaryRgb[0] : accentRgb[0], isClassic ? primaryRgb[1] : accentRgb[1], isClassic ? primaryRgb[2] : accentRgb[2]);
        doc.rect(0, footerY, pageW, footerH, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8 * scale);
        doc.text(
          `${footerPrimaryLabel}: ${clinicSettings.address || clinicName}`,
          contentLeft,
          footerY + 6.5,
        );
        doc.text(
          `${footerSecondaryLabel}: ${appointmentCallout}`,
          contentLeft,
          footerY + 12,
        );
      } else {
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.line(contentLeft, footerY + 2, contentRight, footerY + 2);
        doc.setTextColor(75, 85, 99);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6 * scale);
        doc.text(
          `${clinicSettings.address || clinicName}  ·  ${appointmentCallout}`,
          pageW / 2,
          footerY + 8,
          { align: 'center' },
        );
      }
    }
  };

  drawChrome();

  let y = isCustomLetterhead
    ? Math.max(16, tpl.marginTopMm)
    : isModern
      ? isA5
        ? 38
        : 44
      : isCompact
        ? 27
        : isExecutive
          ? 36
          : 42;

  // Custom letterhead title row
  if (isCustomLetterhead) {
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12 * scale);
    doc.text(docTitle, contentLeft, y);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.5 * scale);
    doc.setTextColor(17, 24, 39);
    doc.text(`Bill #: ${bill.billNumber}  |  Date: ${bill.billDate}`, contentRight, y, {
      align: 'right',
    });
    y += 7;
  }

  // Patient & Payment Metadata Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(contentLeft, y - 3, contentWidth, 21 * scale, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8 * scale);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO', contentLeft + 3, y + 2);
  doc.text('PAYMENT DETAILS', contentLeft + contentWidth * 0.56, y + 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5 * scale);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.patientName, contentLeft + 3, y + 7.5 * scale);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8 * scale);
  doc.setTextColor(71, 85, 105);
  doc.text(`UHID: ${bill.patientUhid}  ·  Mobile: ${bill.patientMobile}`, contentLeft + 3, y + 12.2 * scale);
  if (bill.doctorName) {
    doc.text(`Consulting Doctor: ${bill.doctorName}`, contentLeft + 3, y + 16.2 * scale);
  }

  const rightMetaX = contentLeft + contentWidth * 0.56;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2 * scale);
  doc.setTextColor(15, 23, 42);
  doc.text(
    bill.paymentStatus === 'draft'
      ? 'Status: DRAFT (Review Prices)'
      : `Method: ${formatPaymentMethod(bill.paymentMethod)}${bill.paymentReference ? ` (${bill.paymentReference})` : ''}`,
    rightMetaX,
    y + 7.5 * scale,
  );
  doc.text(
    bill.rxNumber
      ? `Linked Rx: ${bill.rxNumber}`
      : bill.appointmentToken
        ? `Token: ${bill.appointmentToken}`
        : `Status: ${bill.paymentStatus.toUpperCase()}`,
    rightMetaX,
    y + 12.2 * scale,
  );
  doc.text(`Bill Date: ${bill.billDate}`, rightMetaX, y + 16.2 * scale);

  y += 24 * scale;

  // Line Items Table
  const colIdx = contentLeft + 2;
  const colDesc = contentLeft + 9;
  const colQty = contentLeft + contentWidth * 0.62;
  const colRate = contentLeft + contentWidth * 0.77;
  const colAmt = contentRight - 2;

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(contentLeft, y - 3.5, contentWidth, 7 * scale, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2 * scale);
  doc.text('#', colIdx, y + 1);
  doc.text('Description / Service', colDesc, y + 1);
  doc.text('Qty', colQty, y + 1, { align: 'right' });
  doc.text('Unit Price', colRate, y + 1, { align: 'right' });
  doc.text('Amount', colAmt, y + 1, { align: 'right' });
  y += 7 * scale;

  bill.items.forEach((item, idx) => {
    const descLines = doc.splitTextToSize(item.description, colQty - colDesc - 10);
    const rowH = Math.max(6.2 * scale, descLines.length * (4.2 * scale) + 2);
    if (y + rowH > maxBodyY) {
      doc.addPage();
      drawChrome();
      y = isCustomLetterhead ? Math.max(20, tpl.marginTopMm) : 44;
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(contentLeft, y - 3.5, contentWidth, rowH, 'F');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4 * scale);
    doc.setTextColor(100, 116, 139);
    doc.text(`${idx + 1}`, colIdx, y + 0.5);

    doc.setTextColor(15, 23, 42);
    doc.text(descLines, colDesc, y + 0.5);
    doc.text(String(item.quantity), colQty, y + 0.5, { align: 'right' });
    doc.text(formatMoneyPdf(item.unitPrice, currency), colRate, y + 0.5, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(formatMoneyPdf(item.quantity * item.unitPrice, currency), colAmt, y + 0.5, {
      align: 'right',
    });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(contentLeft, y + rowH - 3.5, contentRight, y + rowH - 3.5);
    y += rowH;
  });

  y += 4;

  // Totals Block (Right Aligned) + Paid Stamp (Left)
  const totalsX = contentLeft + contentWidth * 0.54;
  const totalsW = contentRight - totalsX;

  if (tpl.showPaidStamp || bill.paymentStatus === 'draft' || bill.paymentStatus === 'refunded') {
    const stampColor: [number, number, number] =
      bill.paymentStatus === 'paid'
        ? [16, 122, 87]
        : bill.paymentStatus === 'partial'
          ? [180, 83, 9]
          : bill.paymentStatus === 'draft'
            ? [67, 56, 202]
            : bill.paymentStatus === 'refunded'
              ? [153, 27, 27]
              : [185, 28, 28];
    const stampText =
      bill.paymentStatus === 'draft'
        ? 'DRAFT BILL'
        : bill.paymentStatus === 'refunded'
          ? 'REFUNDED'
          : bill.paymentStatus.toUpperCase();
    doc.setDrawColor(stampColor[0], stampColor[1], stampColor[2]);
    doc.setLineWidth(0.7);
    doc.roundedRect(contentLeft + 2, y, 40 * scale, 11 * scale, 1.5, 1.5, 'S');
    doc.setTextColor(stampColor[0], stampColor[1], stampColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5 * scale);
    doc.text(stampText, contentLeft + 2 + 20 * scale, y + 7.2 * scale, {
      align: 'center',
    });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5 * scale);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal', totalsX, y + 2);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(bill.subtotal, currency), contentRight, y + 2, { align: 'right' });
  y += 5.5 * scale;

  if (bill.discountAmount > 0) {
    doc.setTextColor(71, 85, 105);
    doc.text(
      bill.discountReason ? `Discount (${bill.discountReason.slice(0, 22)})` : 'Discount',
      totalsX,
      y + 2,
    );
    doc.setTextColor(15, 23, 42);
    doc.text(`- ${formatMoneyPdf(bill.discountAmount, currency)}`, contentRight, y + 2, {
      align: 'right',
    });
    y += 5.5 * scale;
  }

  if (bill.taxPercent > 0 || bill.taxAmount > 0) {
    doc.setTextColor(71, 85, 105);
    doc.text(`${taxLabel} (${bill.taxPercent}%)`, totalsX, y + 2);
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoneyPdf(bill.taxAmount, currency), contentRight, y + 2, { align: 'right' });
    y += 5.5 * scale;
  }

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.roundedRect(totalsX - 2, y - 1, totalsW + 2, 8.5 * scale, 1.2, 1.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5 * scale);
  doc.text('GRAND TOTAL', totalsX + 1, y + 4.8 * scale);
  doc.text(formatMoneyPdf(bill.grandTotal, currency), contentRight - 1.5, y + 4.8 * scale, {
    align: 'right',
  });
  y += 10.5 * scale;

  const paidAmt =
    bill.amountPaid !== undefined
      ? bill.amountPaid
      : bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded'
        ? bill.grandTotal
        : 0;
  const balDue =
    bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded'
      ? 0
      : bill.balanceDue !== undefined
        ? bill.balanceDue
        : Math.max(0, bill.grandTotal - paidAmt);

  if (bill.paymentStatus === 'partial' || bill.paymentStatus === 'pending') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2 * scale);
    doc.setTextColor(71, 85, 105);
    doc.text('Amount Paid', totalsX, y + 2);
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoneyPdf(paidAmt, currency), contentRight, y + 2, { align: 'right' });
    y += 5 * scale;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(180, 83, 9);
    doc.text('Balance Due', totalsX, y + 2);
    doc.text(formatMoneyPdf(balDue, currency), contentRight, y + 2, { align: 'right' });
    y += 6 * scale;
  }

  if (bill.paymentStatus === 'refunded' && (bill.refundAmount || 0) > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2 * scale);
    doc.setTextColor(153, 27, 27);
    doc.text(
      `Refunded (${formatPaymentMethod(bill.refundMethod || bill.paymentMethod)})`,
      totalsX,
      y + 2,
    );
    doc.text(formatMoneyPdf(bill.refundAmount || 0, currency), contentRight, y + 2, {
      align: 'right',
    });
    y += 5 * scale;
    if (bill.refundReason || bill.refundDate) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6 * scale);
      doc.text(
        `${bill.refundDate ? `${bill.refundDate} · ` : ''}${bill.refundReason || ''}`,
        totalsX,
        y + 1.5,
      );
      y += 5.5 * scale;
    }
  }

  y += 2.5 * scale;

  if (bill.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8 * scale);
    doc.setTextColor(71, 85, 105);
    doc.text('Notes:', contentLeft, y);
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(bill.notes, contentWidth - 14);
    doc.text(noteLines, contentLeft + 13, y);
    y += noteLines.length * 4 + 3;
  }

  if (tpl.termsText.trim()) {
    const termsLines = doc.splitTextToSize(tpl.termsText.trim(), contentWidth);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5 * scale);
    doc.setTextColor(100, 116, 139);
    doc.text(termsLines, contentLeft, Math.min(y + 2, maxBodyY - 10));
  }

  if (tpl.showSignature) {
    const sigY = isCustomLetterhead
      ? pageH - Math.max(14, tpl.marginBottomMm) - 3
      : (tpl.showFooterBand ? footerY : pageH - 12) - 8;
    doc.setDrawColor(107, 114, 128);
    doc.setLineWidth(0.3);
    doc.line(contentRight - 44 * scale, sigY - 4.5, contentRight, sigY - 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2 * scale);
    doc.setTextColor(15, 23, 42);
    doc.text('Authorized Signatory', contentRight, sigY, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2 * scale);
    doc.setTextColor(100, 116, 139);
    doc.text(clinicName, contentRight, sigY + 3.5 * scale, { align: 'right' });
  }

  const safeBill = bill.billNumber.replace(/[^A-Za-z0-9_-]/g, '_');
  const safeUhid = bill.patientUhid.replace(/[^A-Za-z0-9_-]/g, '_');
  doc.save(`${safeBill}_${safeUhid}.pdf`);
}

function buildStandaloneBillHtml(data: BillDocumentData): string {
  const { bill, clinicSettings } = data;
  const tpl = resolveTemplate(data);
  const assets = data.assets;

  const isA5 = tpl.paperSize === 'A5';
  const pageW = isA5 ? '148mm' : '210mm';
  const pageH = isA5 ? '210mm' : '297mm';
  const primaryColor = safeHex(tpl.primaryColor, '#3f6ebc');
  const accentColor = safeHex(tpl.accentColor, '#171b2d');
  const currency = escapeHtml(tpl.currencySymbol.trim() || '₹');
  const taxLabel = escapeHtml(tpl.taxLabel.trim() || 'GST');

  const clinicName = escapeHtml(clinicSettings.clinicName || 'Clinic Script Studio');
  const docTitle = escapeHtml(tpl.headerTitle.trim() || 'TAX INVOICE / CLINIC BILL');
  const docSubtitle = escapeHtml(
    tpl.headerSubtitle.trim() ||
      clinicSettings.senderLabel ||
      'Outpatient Consultation & Diagnostic Services',
  );
  const footerPrimaryLabel = escapeHtml(tpl.footerPrimaryLabel.trim() || 'Clinic Address');
  const footerSecondaryLabel = escapeHtml(tpl.footerSecondaryLabel.trim() || 'Billing Desk');
  const clinicAddress = escapeHtml(clinicSettings.address || clinicSettings.clinicName || '');
  const callout = escapeHtml(
    tpl.appointmentCallout.trim() ||
      (clinicSettings.phone
        ? `Billing & Appointments Helpline: ${clinicSettings.phone}`
        : `${clinicSettings.clinicName || 'Clinic Script Studio'} — Official Billing Receipt`),
  );

  const bgImgUrl = isSafeRasterDataUrl(assets?.backgroundDataUrl) ? assets!.backgroundDataUrl : null;
  const logoImgUrl = isSafeRasterDataUrl(assets?.logoDataUrl) ? assets!.logoDataUrl : null;

  const isCustomLetterhead = tpl.preset === 'custom-letterhead';
  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';

  const statusColor =
    bill.paymentStatus === 'paid'
      ? '#0f766e'
      : bill.paymentStatus === 'partial'
        ? '#b45309'
        : bill.paymentStatus === 'draft'
          ? '#4338ca'
          : '#b91c1c';
  const stampLabel =
    bill.paymentStatus === 'draft'
      ? 'DRAFT BILL'
      : bill.paymentStatus === 'refunded'
        ? 'REFUNDED'
        : bill.paymentStatus.toUpperCase();
  const paidAmt =
    bill.amountPaid !== undefined
      ? bill.amountPaid
      : bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded'
        ? bill.grandTotal
        : 0;
  const balDue =
    bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded'
      ? 0
      : bill.balanceDue !== undefined
        ? bill.balanceDue
        : Math.max(0, bill.grandTotal - paidAmt);

  const contentPad = isCustomLetterhead
    ? `${tpl.marginTopMm}mm ${tpl.marginRightMm}mm ${tpl.marginBottomMm}mm ${tpl.marginLeftMm}mm`
    : isClassic
      ? isA5
        ? '12mm 10mm 22mm 20mm'
        : '14mm 14mm 26mm 26mm'
      : isModern
        ? isA5
          ? '34mm 11mm 22mm 11mm'
          : '42mm 15mm 24mm 15mm'
        : isExecutive
          ? '15mm 16mm 22mm 16mm'
          : '10mm 11mm 16mm 11mm';

  const itemsRows = bill.items
    .map(
      (it, idx) => `
      <tr>
        <td style="text-align:center;color:#64748b;">${idx + 1}</td>
        <td>${escapeHtml(it.description)}</td>
        <td style="text-align:right;">${it.quantity}</td>
        <td style="text-align:right;">${formatMoneyHtml(it.unitPrice, currency)}</td>
        <td style="text-align:right;font-weight:700;">${formatMoneyHtml(it.quantity * it.unitPrice, currency)}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(bill.billNumber)} — ${escapeHtml(bill.patientName)}</title>
<style>
  @page { size: ${tpl.paperSize} portrait; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body {
    margin: 0; padding: 0; width: ${pageW}; height: ${pageH};
    background: #ffffff; color: #0f172a;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: ${isA5 ? '8pt' : '9.2pt'};
  }
  .page { position: relative; width: ${pageW}; min-height: ${pageH}; background: #ffffff; overflow: hidden; }
  .bg-letterhead { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; pointer-events: none; }
  .left-stripe { position: absolute; top: 0; bottom: 0; left: 0; width: ${isA5 ? '10mm' : '14mm'}; background: ${accentColor}; border-right: 2.5mm solid ${primaryColor}; z-index: 1; }
  .modern-banner { position: absolute; top: 0; left: 0; right: 0; height: ${isA5 ? '28mm' : '34mm'}; background: ${primaryColor}; border-bottom: 2.2mm solid ${accentColor}; padding: 0 14mm; display: flex; align-items: center; justify-content: space-between; color: #ffffff; z-index: 2; }
  .exec-frame { position: absolute; inset: 8mm; border: 1mm solid ${accentColor}; outline: 0.35mm solid ${primaryColor}; outline-offset: -3mm; pointer-events: none; z-index: 1; }
  .compact-bar { position: absolute; top: 0; left: 0; right: 0; height: 3.5mm; background: ${primaryColor}; z-index: 2; }
  .content { position: relative; z-index: 2; padding: ${contentPad}; min-height: ${pageH}; display: flex; flex-direction: column; }
  .header-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; padding-bottom: 3.5mm; border-bottom: 0.5mm solid ${primaryColor}; margin-bottom: 4.5mm; }
  .logo-box { display: flex; align-items: center; gap: 3.5mm; }
  .logo-img { width: ${isA5 ? '12mm' : '16mm'}; height: ${isA5 ? '12mm' : '16mm'}; object-fit: contain; background: #ffffff; border-radius: 1.5mm; padding: 1mm; }
  .clinic-title { font-size: ${isA5 ? '12pt' : '15pt'}; font-weight: 800; color: ${accentColor}; margin: 0; }
  .clinic-sub { font-size: ${isA5 ? '7.2pt' : '8.2pt'}; color: #475569; margin-top: 0.8mm; }
  .doc-title { font-size: ${isA5 ? '10pt' : '12.5pt'}; font-weight: 800; color: ${primaryColor}; text-align: right; }
  .bill-meta { font-family: ui-monospace, monospace; font-size: 8pt; color: #334155; text-align: right; margin-top: 1mm; }
  .meta-card { display: flex; justify-content: space-between; gap: 6mm; background: #f8fafc; border: 0.3mm solid #e2e8f0; border-radius: 2mm; padding: 3mm 4mm; margin-bottom: 5mm; }
  .meta-col { flex: 1; }
  .meta-lbl { font-size: 7pt; font-weight: 700; letter-spacing: 0.06em; color: #64748b; text-transform: uppercase; margin-bottom: 1.2mm; }
  .meta-main { font-size: ${isA5 ? '8.5pt' : '9.8pt'}; font-weight: 700; color: #0f172a; }
  .meta-sub { font-size: ${isA5 ? '7.4pt' : '8.2pt'}; color: #475569; margin-top: 0.8mm; }
  table { width: 100%; border-collapse: collapse; font-size: ${isA5 ? '7.8pt' : '8.6pt'}; }
  thead th { background: ${primaryColor}; color: #ffffff; padding: 2mm 2.2mm; text-align: left; font-weight: 700; }
  tbody td { padding: 2.2mm; border-bottom: 0.25mm solid #e2e8f0; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  .summary-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; margin-top: 5mm; }
  .stamp { display: inline-block; border: 0.7mm solid ${statusColor}; color: ${statusColor}; padding: 1.8mm 5mm; border-radius: 1.5mm; font-size: ${isA5 ? '9.5pt' : '11.5pt'}; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
  .totals { width: 46%; margin-left: auto; font-size: ${isA5 ? '8pt' : '8.8pt'}; }
  .tot-line { display: flex; justify-content: space-between; padding: 1.2mm 0; color: #334155; }
  .tot-grand { display: flex; justify-content: space-between; margin-top: 1.5mm; padding: 2.2mm 3mm; background: ${primaryColor}; color: #ffffff; border-radius: 1.5mm; font-weight: 800; font-size: ${isA5 ? '9pt' : '10pt'}; }
  .notes { margin-top: 4mm; font-size: 8pt; color: #475569; }
  .terms { margin-top: 3mm; font-size: 7.4pt; color: #64748b; font-style: italic; }
  .sig-wrap { margin-top: auto; padding-top: 6mm; display: flex; justify-content: flex-end; }
  .sig-box { width: 46mm; text-align: right; }
  .sig-line { border-top: 0.35mm solid #64748b; padding-top: 1.2mm; font-size: 8.2pt; font-weight: 700; }
  .sig-sub { font-size: 7.2pt; color: #64748b; }
  .footer-band { position: absolute; left: 0; right: 0; bottom: 0; padding: 3mm 14mm; background: ${isClassic ? primaryColor : isModern ? accentColor : '#ffffff'}; color: ${isClassic || isModern ? '#ffffff' : '#475569'}; border-top: ${isClassic || isModern ? 'none' : `0.35mm solid ${primaryColor}`}; font-size: 7.6pt; line-height: 1.45; z-index: 3; }
</style>
</head>
<body>
  <div class="page">
    ${bgImgUrl ? `<img src="${bgImgUrl}" alt="" class="bg-letterhead" style="opacity:${(tpl.backgroundOpacity / 100).toFixed(2)};" />` : ''}
    ${isClassic && tpl.showLeftStripe ? '<div class="left-stripe"></div>' : ''}
    ${isExecutive ? '<div class="exec-frame"></div>' : ''}
    ${isCompact ? '<div class="compact-bar"></div>' : ''}
    ${
      isModern
        ? `<div class="modern-banner">
            <div class="logo-box">
              ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="logo-img" />` : ''}
              <div>
                <div style="font-size:${isA5 ? '11.5pt' : '14pt'};font-weight:800;">${clinicName}</div>
                <div style="font-size:${isA5 ? '7.2pt' : '8.2pt'};opacity:0.9;">${docSubtitle}</div>
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:${isA5 ? '9.5pt' : '11.5pt'};font-weight:800;">${docTitle}</div>
              <div style="font-family:ui-monospace,monospace;font-size:8pt;opacity:0.9;">${escapeHtml(bill.billNumber)} · ${escapeHtml(bill.billDate)}</div>
            </div>
          </div>`
        : ''
    }

    <div class="content">
      ${
        !isModern && !isCustomLetterhead
          ? `<div class="header-row">
              <div class="logo-box">
                ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="logo-img" />` : ''}
                <div>
                  <h1 class="clinic-title">${clinicName}</h1>
                  <div class="clinic-sub">${docSubtitle}</div>
                </div>
              </div>
              <div>
                <div class="doc-title">${docTitle}</div>
                <div class="bill-meta">Bill #: ${escapeHtml(bill.billNumber)}</div>
                <div class="bill-meta">Date: ${escapeHtml(bill.billDate)}</div>
              </div>
            </div>`
          : isCustomLetterhead
            ? `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4mm;">
                <div class="doc-title" style="text-align:left;">${docTitle}</div>
                <div class="bill-meta">Bill #: ${escapeHtml(bill.billNumber)} · Date: ${escapeHtml(bill.billDate)}</div>
              </div>`
            : ''
      }

      <div class="meta-card">
        <div class="meta-col">
          <div class="meta-lbl">Billed To</div>
          <div class="meta-main">${escapeHtml(bill.patientName)}</div>
          <div class="meta-sub">UHID: ${escapeHtml(bill.patientUhid)} · Mobile: ${escapeHtml(bill.patientMobile)}</div>
          ${bill.doctorName ? `<div class="meta-sub">Doctor: ${escapeHtml(bill.doctorName)}</div>` : ''}
        </div>
        <div class="meta-col" style="text-align:right;">
          <div class="meta-lbl">Payment Summary</div>
          <div class="meta-sub">Method: <strong>${escapeHtml(formatPaymentMethod(bill.paymentMethod))}</strong>${bill.paymentReference ? ` · Ref: <span style="font-family:ui-monospace,monospace;">${escapeHtml(bill.paymentReference)}</span>` : ''}</div>
          <div class="meta-sub">Status: <strong style="color:${statusColor};">${escapeHtml(stampLabel)}</strong></div>
          ${bill.rxNumber ? `<div class="meta-sub">Prescription: <strong style="font-family:ui-monospace,monospace;">${escapeHtml(bill.rxNumber)}</strong></div>` : ''}
          ${bill.appointmentToken ? `<div class="meta-sub">Appointment Token: <strong style="font-family:ui-monospace,monospace;">${escapeHtml(bill.appointmentToken)}</strong></div>` : ''}
          <div class="meta-sub">Date: ${escapeHtml(bill.billDate)}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:28px;text-align:center;">#</th>
            <th>Description / Service</th>
            <th style="width:12%;text-align:right;">Qty</th>
            <th style="width:20%;text-align:right;">Unit Price</th>
            <th style="width:22%;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>${itemsRows}</tbody>
      </table>

      <div class="summary-row">
        <div>
          ${tpl.showPaidStamp || bill.paymentStatus === 'draft' || bill.paymentStatus === 'refunded' ? `<div class="stamp">${escapeHtml(stampLabel)}</div>` : ''}
        </div>
        <div class="totals">
          <div class="tot-line"><span>Subtotal</span><span>${formatMoneyHtml(bill.subtotal, currency)}</span></div>
          ${bill.discountAmount > 0 ? `<div class="tot-line"><span>Discount${bill.discountReason ? ` (${escapeHtml(bill.discountReason)})` : ''}</span><span>- ${formatMoneyHtml(bill.discountAmount, currency)}</span></div>` : ''}
          ${bill.taxPercent > 0 || bill.taxAmount > 0 ? `<div class="tot-line"><span>${taxLabel} (${bill.taxPercent}%)</span><span>${formatMoneyHtml(bill.taxAmount, currency)}</span></div>` : ''}
          <div class="tot-grand"><span>Grand Total</span><span>${formatMoneyHtml(bill.grandTotal, currency)}</span></div>
          ${bill.paymentStatus === 'partial' || bill.paymentStatus === 'pending' ? `<div class="tot-line" style="margin-top:1.5mm;"><span>Amount Paid</span><span>${formatMoneyHtml(paidAmt, currency)}</span></div><div class="tot-line" style="font-weight:700;color:#b45309;"><span>Balance Due</span><span>${formatMoneyHtml(balDue, currency)}</span></div>` : ''}
          ${bill.paymentStatus === 'refunded' && (bill.refundAmount || 0) > 0 ? `<div class="tot-line" style="margin-top:1.5mm;font-weight:700;color:#b91c1c;"><span>Refunded (${escapeHtml(formatPaymentMethod(bill.refundMethod || bill.paymentMethod))})</span><span>${formatMoneyHtml(bill.refundAmount || 0, currency)}</span></div>${bill.refundReason ? `<div class="meta-sub" style="text-align:right;color:#991b1b;">${escapeHtml(bill.refundDate ? `${bill.refundDate} · ` : '')}${escapeHtml(bill.refundReason)}</div>` : ''}` : ''}
        </div>
      </div>

      ${bill.notes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(bill.notes)}</div>` : ''}
      ${tpl.termsText.trim() ? `<div class="terms">${escapeHtml(tpl.termsText.trim())}</div>` : ''}

      ${
        tpl.showSignature
          ? `<div class="sig-wrap">
              <div class="sig-box">
                <div class="sig-line">Authorized Signatory</div>
                <div class="sig-sub">${clinicName}</div>
              </div>
            </div>`
          : ''
      }
    </div>

    ${
      !isCustomLetterhead && tpl.showFooterBand
        ? `<div class="footer-band">
            <div><strong>${footerPrimaryLabel}:</strong> ${clinicAddress}</div>
            <div><strong>${footerSecondaryLabel}:</strong> ${callout}</div>
          </div>`
        : ''
    }
  </div>
</body>
</html>`;
}

/**
 * Prints ONLY the standalone clinic bill / invoice via a hidden isolated iframe.
 */
export function printBillOnly(data: BillDocumentData): void {
  const html = buildStandaloneBillHtml(data);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    const fallbackTimer = window.setTimeout(cleanup, 60000);
    win.addEventListener(
      'afterprint',
      () => {
        window.clearTimeout(fallbackTimer);
        cleanup();
      },
      { once: true },
    );
    win.focus();
    win.print();
  };

  iframe.srcdoc = html;
  document.body.appendChild(iframe);
}
