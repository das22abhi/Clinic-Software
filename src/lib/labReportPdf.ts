import { jsPDF } from 'jspdf';
import { drawCode128OnJsPdf, generateQrDataUrl } from './barcodeQr';
import { LAB_FLAG_META } from './labService';
import type {
  ClinicSettingsRecord,
  LabReportRecord,
  LabSampleRecord,
  OrganizationRecord,
} from '../types/clinic';

export interface LabReportPdfContext {
  report: LabReportRecord;
  sample?: LabSampleRecord | null;
  organization?: OrganizationRecord | null;
  clinicSettings: ClinicSettingsRecord;
}

async function buildLabReportJsPdf(ctx: LabReportPdfContext): Promise<{
  doc: jsPDF;
  filename: string;
}> {
  const { report, sample, organization, clinicSettings } = ctx;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const left = 14;
  const right = pageW - 14;
  const width = right - left;

  const orgName =
    organization?.name || report.organizationName || clinicSettings.clinicName || 'Pathology Laboratory';
  const orgAddress = organization?.address || clinicSettings.address || '';
  const orgPhone = organization?.phone || clinicSettings.phone || '';
  const orgEmail = organization?.email || clinicSettings.email || '';
  const orgReg = organization?.registrationNumber || '';

  let qrDataUrl = '';
  try {
    qrDataUrl = await generateQrDataUrl(
      JSON.stringify({
        rpt: report.reportNumber,
        ord: report.orderNumber,
        uhid: report.patientUhid,
        st: report.status,
        v: report.verifiedAt || '',
      }),
      140,
    );
  } catch {
    qrDataUrl = '';
  }

  const drawHeaderAndFooter = (pageNum: number) => {
    // Top Clinical Teal Accent Strip
    doc.setFillColor(15, 118, 110);
    doc.rect(0, 0, pageW, 5, 'F');

    // Lab Organisation Header
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(orgName, left, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    const contactParts = [orgAddress, orgPhone ? `Tel: ${orgPhone}` : '', orgEmail].filter(Boolean);
    if (contactParts.length > 0) {
      const lines = doc.splitTextToSize(contactParts.join(' · '), width - 48);
      doc.text(lines.slice(0, 2), left, 19);
    }
    if (orgReg) {
      doc.setFontSize(7.8);
      doc.text(`Lab Reg. No.: ${orgReg}`, left, 27);
    }

    // Right: Report Header + QR Verification
    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', right - 18, 9, 18, 18, undefined, 'FAST');
    }
    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('LABORATORY TEST REPORT', right - (qrDataUrl ? 21 : 0), 14, { align: 'right' });

    doc.setFont('courier', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(report.reportNumber, right - (qrDataUrl ? 21 : 0), 19.5, { align: 'right' });
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Order: ${report.orderNumber} | Page ${pageNum}`,
      right - (qrDataUrl ? 21 : 0),
      24.2,
      { align: 'right' },
    );

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(left, 30, right, 30);

    // Patient & Specimen Metadata Grid
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(left, 33, width, 24, 1.5, 1.5, 'FD');

    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.text('Patient Name:', left + 3, 39);
    doc.text('UHID:', left + 3, 45);
    doc.text('Referred By:', left + 3, 51);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${report.patientName} (${report.patientAge}y · ${report.patientGender})`,
      left + 27,
      39,
    );
    doc.setFont('courier', 'bold');
    doc.text(report.patientUhid, left + 27, 45);
    doc.setFont('helvetica', 'normal');
    doc.text(report.referringDoctorName || 'Attending Clinician', left + 27, 51);

    const midX = left + width * 0.56;
    doc.setTextColor(71, 85, 105);
    doc.text('Sample ID:', midX, 39);
    doc.text('Collected:', midX, 45);
    doc.text('Reported:', midX, 51);

    doc.setTextColor(15, 23, 42);
    doc.setFont('courier', 'bold');
    doc.text(report.sampleCode || sample?.sampleCode || '—', midX + 20, 39);
    doc.setFont('helvetica', 'normal');
    doc.text(
      sample?.collectedAt ? sample.collectedAt.slice(0, 16).replace('T', ' ') : '—',
      midX + 20,
      45,
    );
    doc.text(
      report.publishedAt
        ? report.publishedAt.slice(0, 16).replace('T', ' ')
        : report.verifiedAt
          ? report.verifiedAt.slice(0, 16).replace('T', ' ')
          : 'Draft / Pending Verification',
      midX + 20,
      51,
    );

    // Sample Code128 barcode inside bottom-left of metadata or footer
    if (report.sampleCode) {
      drawCode128OnJsPdf(doc, report.sampleCode, right - 40, 35, 37, 6);
    }

    // Footer disclaimer line
    doc.setDrawColor(226, 232, 240);
    doc.line(left, pageH - 16, right, pageH - 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Clinical Laboratory Report · Reference ranges are age & gender calibrated · Correlate clinically.',
      left,
      pageH - 10,
    );
    doc.text(
      `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      right,
      pageH - 10,
      { align: 'right' },
    );
  };

  let pageNum = 1;
  drawHeaderAndFooter(pageNum);
  let y = 64;
  const maxBodyY = pageH - 54;

  const ensureSpace = (needed: number) => {
    if (y + needed > maxBodyY) {
      doc.addPage();
      pageNum += 1;
      drawHeaderAndFooter(pageNum);
      y = 64;
    }
  };

  // Draft / Unverified Warning Banner
  if (report.status !== 'published' && report.status !== 'verified') {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(left, y - 3, width, 8, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(146, 64, 14);
    doc.text(
      `${report.status.toUpperCase().replace('_', ' ')} — NOT YET VERIFIED BY PATHOLOGIST`,
      left + width / 2,
      y + 2,
      { align: 'center' },
    );
    y += 11;
  }

  // Category & Ordered Tests Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 118, 110);
  doc.text(
    `${(report.testCategory || 'LABORATORY').toUpperCase()} — ${report.testNames.join(', ')}`.slice(
      0,
      95,
    ),
    left,
    y,
  );
  y += 6;

  // Table Header
  const colParam = left + 2;
  const colObserved = left + width * 0.42;
  const colUnit = left + width * 0.56;
  const colRef = left + width * 0.68;
  const colFlag = left + width * 0.87;

  const drawTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(left, y - 3.5, width, 6.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text('Investigation / Parameter', colParam, y + 0.6);
    doc.text('Observed', colObserved, y + 0.6);
    doc.text('Unit', colUnit, y + 0.6);
    doc.text('Reference Range', colRef, y + 0.6);
    doc.text('Status', colFlag, y + 0.6);
    y += 6.5;
  };

  drawTableHeader();

  let currentTestGroup = '';
  for (const row of report.results) {
    if (row.testName && row.testName !== currentTestGroup) {
      currentTestGroup = row.testName;
      ensureSpace(8);
      doc.setFillColor(248, 250, 252);
      doc.rect(left, y - 3, width, 5.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(currentTestGroup, colParam, y + 0.6);
      y += 6;
    }

    const paramLines = doc.splitTextToSize(row.parameterName, colObserved - colParam - 3);
    const refLines = doc.splitTextToSize(row.refRangeDisplay || '—', colFlag - colRef - 2);
    const remarkLines = row.remarks ? doc.splitTextToSize(`Note: ${row.remarks}`, width - 10) : [];
    const rowH =
      Math.max(5.5, Math.max(paramLines.length, refLines.length) * 3.9 + 1.6) +
      (remarkLines.length > 0 ? remarkLines.length * 3.5 + 1 : 0);

    if (y + rowH > maxBodyY) {
      ensureSpace(rowH + 8);
      drawTableHeader();
    }

    const flagMeta = LAB_FLAG_META[row.flag] || LAB_FLAG_META.normal;
    const isAbnormal = row.flag !== 'normal';

    doc.setFont('helvetica', isAbnormal ? 'bold' : 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(paramLines, colParam + 1, y);

    if (flagMeta.isCritical) {
      doc.setTextColor(185, 28, 28);
    } else if (isAbnormal) {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    doc.setFont('courier', 'bold');
    doc.text((row.observedValue || '—').slice(0, 18), colObserved, y);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text((row.unit || '—').slice(0, 14), colUnit, y);
    doc.text(refLines, colRef, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    if (flagMeta.isCritical) {
      doc.setTextColor(185, 28, 28);
    } else if (isAbnormal) {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(21, 128, 61);
    }
    doc.text(flagMeta.shortLabel, colFlag, y);

    let nextY = y + Math.max(4.5, Math.max(paramLines.length, refLines.length) * 3.9);
    if (remarkLines.length > 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(remarkLines, colParam + 2, nextY + 0.8);
      nextY += remarkLines.length * 3.5 + 1;
    }

    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.2);
    doc.line(left, nextY + 1, right, nextY + 1);
    y = nextY + 4;
  }

  // Remarks Section
  if (report.technicianRemarks || report.pathologistRemarks) {
    ensureSpace(16);
    y += 2;
    if (report.technicianRemarks) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text('Technical Notes:', left, y);
      doc.setFont('helvetica', 'normal');
      const tLines = doc.splitTextToSize(report.technicianRemarks, width - 28);
      doc.text(tLines, left + 27, y);
      y += Math.max(5, tLines.length * 3.8 + 1.5);
    }
    if (report.pathologistRemarks) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('Pathologist Remarks:', left, y);
      doc.setFont('helvetica', 'normal');
      const pLines = doc.splitTextToSize(report.pathologistRemarks, width - 34);
      doc.text(pLines, left + 33, y);
      y += Math.max(5, pLines.length * 3.8 + 2);
    }
  }

  // Verification & Digital Signature Block
  const sigBlockY = Math.max(y + 8, pageH - 48);
  if (sigBlockY > pageH - 22) {
    doc.addPage();
    pageNum += 1;
    drawHeaderAndFooter(pageNum);
  }
  const finalSigY = Math.min(sigBlockY, pageH - 44);

  // Left: Lab Technician attribution
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Prepared / Tested By: ${report.technicianName || 'Lab Technician'}`, left, finalSigY + 8);
  if (report.sampleCode) {
    doc.text(`Specimen ID: ${report.sampleCode}`, left, finalSigY + 12.5);
  }

  // Right: Verifying Pathologist Digital Signature Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(right - 72, finalSigY - 2, 72, 22, 1.5, 1.5, 'FD');

  if (report.status === 'published' || report.status === 'verified') {
    doc.setFont('times', 'italic');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(report.pathologistSignature || report.pathologistName, right - 36, finalSigY + 5, {
      align: 'center',
    });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(report.pathologistName || 'Verifying Pathologist', right - 36, finalSigY + 10.5, {
      align: 'center',
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    const credLine = [
      report.pathologistQualification,
      report.pathologistRegNumber ? `Reg: ${report.pathologistRegNumber}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    doc.text(credLine || 'Authorized Signatory', right - 36, finalSigY + 14.5, { align: 'center' });
    doc.text(
      `Digitally Verified: ${report.verifiedAt.slice(0, 16).replace('T', ' ')}`,
      right - 36,
      finalSigY + 18,
      { align: 'center' },
    );
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text('AWAITING PATHOLOGIST VERIFICATION', right - 36, finalSigY + 10, {
      align: 'center',
    });
  }

  const safeRpt = report.reportNumber.replace(/[^A-Za-z0-9_-]/g, '_');
  const safeUhid = report.patientUhid.replace(/[^A-Za-z0-9_-]/g, '_');
  return { doc, filename: `${safeRpt}_${safeUhid}.pdf` };
}

export async function downloadLabReportPdf(ctx: LabReportPdfContext): Promise<void> {
  const { doc, filename } = await buildLabReportJsPdf(ctx);
  doc.save(filename);
}
