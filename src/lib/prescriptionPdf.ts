import { jsPDF } from 'jspdf';
import { getDefaultDocumentTemplate } from './clinicService';
import {
  getJsPdfImageFormat,
  isSafeRasterDataUrl,
  type TemplateAssetBundle,
} from './templateAssets';
import type {
  ClinicSettingsRecord,
  DocumentTemplateConfig,
  PatientRecord,
  PrescriptionRecord,
} from '../types/clinic';

export interface PrescriptionDocumentData {
  prescription: PrescriptionRecord;
  patient: PatientRecord | null;
  clinicSettings: ClinicSettingsRecord;
  doctorDepartment?: string;
  doctorSpecialization?: string;
  doctorLicenseNumber?: string;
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

function buildDoctorSubtitle(data: PrescriptionDocumentData): string {
  const parts = [data.doctorSpecialization?.trim(), data.doctorDepartment?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Consultant Physician';
}

function buildRegLine(data: PrescriptionDocumentData, showRegNo: boolean): string {
  if (!showRegNo) return '';
  const lic = data.doctorLicenseNumber?.trim();
  return lic ? `Reg. No. ${lic}` : '';
}

function resolveTemplate(data: PrescriptionDocumentData): DocumentTemplateConfig {
  return data.template || getDefaultDocumentTemplate('prescription');
}

/**
 * Generates and downloads a vector PDF using the active saved Prescription Format
 * (supports A4/A5, Classic Stripe, Modern Header, Executive Bordered, Compact, and
 * Custom Uploaded Letterhead with margins, colors, logo, and section visibility toggles).
 */
function buildPrescriptionJsPdf(data: PrescriptionDocumentData): {
  doc: jsPDF;
  filename: string;
} {
  const { prescription, patient, clinicSettings } = data;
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

  const clinicName = tpl.headerTitle.trim() || clinicSettings.clinicName || 'Clinic Script Studio';
  const clinicTagline =
    tpl.headerSubtitle.trim() ||
    clinicSettings.senderLabel ||
    clinicSettings.clinicCode ||
    'Clinical Care';
  const footerPrimaryLabel = tpl.footerPrimaryLabel.trim() || 'Clinic Address';
  const footerSecondaryLabel = tpl.footerSecondaryLabel.trim() || 'Clinic / Lab';
  const appointmentCallout =
    tpl.appointmentCallout.trim() ||
    (clinicSettings.phone
      ? `To book an appointment / Contact Call - ${clinicSettings.phone}`
      : `${clinicName} — Authorized Clinical Prescription`);

  const hasBg = isSafeRasterDataUrl(assets?.backgroundDataUrl);
  const hasLogo = isSafeRasterDataUrl(assets?.logoDataUrl);

  const isCustomLetterhead = tpl.preset === 'custom-letterhead';
  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';

  // Compute safe content boundaries
  let contentLeft = isClassic
    ? isA5
      ? 34
      : 51
    : isCustomLetterhead
      ? Math.max(8, Math.min(pageW - 60, tpl.marginLeftMm))
      : isExecutive
        ? 18
        : isCompact
          ? 12
          : 16;
  let contentRight = isCustomLetterhead
    ? Math.max(contentLeft + 50, pageW - Math.max(8, tpl.marginRightMm))
    : isExecutive
      ? pageW - 18
      : isCompact
        ? pageW - 12
        : pageW - 14;
  const contentWidth = contentRight - contentLeft;

  const footerBandH = isA5 ? 15 : 19;
  const bottomStripH = isA5 ? 10 : 14;
  const footerBandY = pageH - bottomStripH - footerBandH;
  const bodyStartY = isCustomLetterhead
    ? Math.max(16, Math.min(pageH - 70, tpl.marginTopMm))
    : isModern
      ? isA5
        ? 46
        : 54
      : isCompact
        ? 42
        : isExecutive
          ? 52
          : isA5
            ? 62
            : 84;
  const maxBodyY = isCustomLetterhead
    ? pageH - Math.max(18, tpl.marginBottomMm) - (tpl.showSignature ? 16 : 4)
    : (tpl.showFooterBand ? footerBandY : pageH - 18) - (tpl.showSignature ? 20 : 8);

  const drawChrome = () => {
    // Optional uploaded full-bleed background letterhead image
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
        // Simulate opacity wash when < 100% by overlaying translucent white via light fill if needed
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
        // Ignore broken raster decode gracefully
      }
    }

    if (isCustomLetterhead) {
      // Minimal clinical header only if user wants logo or no pre-printed background
      if (!hasBg) {
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setLineWidth(0.5);
        doc.line(contentLeft, bodyStartY - 3, contentRight, bodyStartY - 3);
      }
      if (hasLogo && assets?.logoDataUrl) {
        try {
          doc.addImage(
            assets.logoDataUrl,
            getJsPdfImageFormat(assets.logoDataUrl),
            contentRight - 24,
            Math.max(6, bodyStartY - 16),
            24,
            12,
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
      // 1. Left dark vertical stripe
      if (tpl.showLeftStripe) {
        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(isA5 ? 12 : 19.5, 0, isA5 ? 8.5 : 12, pageH, 'F');
      }

      // 2. Hexagonal badge or uploaded logo on stripe
      if (tpl.showEmblem) {
        const cx = isA5 ? 16.25 : 25.5;
        const cy = isA5 ? 29 : 38;
        const hexR = isA5 ? 14.5 : 20.6;
        const drawHexagon = (r: number, fillRgb: [number, number, number]) => {
          const pts: Array<[number, number]> = [];
          for (let i = 0; i < 6; i++) {
            const angle = ((60 * i - 90) * Math.PI) / 180;
            pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
          }
          doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
          doc.lines(
            pts.slice(1).map((p, idx) => [p[0] - pts[idx][0], p[1] - pts[idx][1]]),
            pts[0][0],
            pts[0][1],
            [1, 1],
            'F',
            true,
          );
        };
        drawHexagon(hexR + 1.4, [255, 255, 255]);
        drawHexagon(hexR, primaryRgb);

        if (hasLogo && assets?.logoDataUrl) {
          try {
            const sz = isA5 ? 15 : 21;
            doc.addImage(
              assets.logoDataUrl,
              getJsPdfImageFormat(assets.logoDataUrl),
              cx - sz / 2,
              cy - sz / 2,
              sz,
              sz,
              undefined,
              'FAST',
            );
          } catch {
            // Fallback to heart motif below
          }
        } else {
          const hs = isA5 ? 0.72 : 1;
          doc.setFillColor(255, 255, 255);
          doc.circle(cx - 4.2 * hs, cy - 1.5 * hs, 5.2 * hs, 'F');
          doc.circle(cx + 4.2 * hs, cy - 1.5 * hs, 5.2 * hs, 'F');
          doc.triangle(
            cx - 9.2 * hs,
            cy - 0.5 * hs,
            cx + 9.2 * hs,
            cy - 0.5 * hs,
            cx,
            cy + 11.2 * hs,
            'F',
          );
          doc.rect(cx - 2.6 * hs, cy - 11.5 * hs, 2.5 * hs, 7 * hs, 'F');
          doc.rect(cx + 1.1 * hs, cy - 10.2 * hs, 2.3 * hs, 6 * hs, 'F');
          doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
          doc.setLineWidth(0.8);
          doc.line(cx - 3 * hs, cy - 2 * hs, cx + 3.5 * hs, cy + 4.5 * hs);
        }
      }

      // 3. Subtle watermark
      if (tpl.showWatermark) {
        doc.setDrawColor(232, 236, 243);
        doc.setLineWidth(1.0);
        const wx = contentLeft + contentWidth * 0.5;
        const wy = pageH * 0.56;
        const ws = isA5 ? 0.65 : 1;
        doc.circle(wx - 12 * ws, wy - 6 * ws, 16 * ws, 'S');
        doc.circle(wx + 12 * ws, wy - 6 * ws, 16 * ws, 'S');
        doc.line(wx - 25 * ws, wy + 4 * ws, wx, wy + 34 * ws);
        doc.line(wx + 25 * ws, wy + 4 * ws, wx, wy + 34 * ws);
        doc.rect(wx - 7 * ws, wy - 33 * ws, 6 * ws, 15 * ws, 'S');
        doc.rect(wx + 3 * ws, wy - 30 * ws, 5.5 * ws, 13 * ws, 'S');
      }

      // 4. Doctor Info (top-left) + Clinic Brand (top-right)
      doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16.5 * scale);
      const docNameLines = doc.splitTextToSize(
        (prescription.doctorName || 'Consultant Physician').toUpperCase(),
        contentWidth * 0.58,
      );
      doc.text(docNameLines, contentLeft, isA5 ? 22 : 30);

      const subtitleY = (isA5 ? 22 : 30) + docNameLines.length * (6.2 * scale);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(buildDoctorSubtitle(data), contentLeft, subtitleY);
      const regLine = buildRegLine(data, tpl.showRegNo);
      if (regLine) {
        doc.text(regLine, contentLeft, subtitleY + 4.8 * scale);
      }

      // Clinic right side
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13 * scale);
      const clinicLines = doc.splitTextToSize(clinicName, contentWidth * 0.4);
      doc.text(clinicLines, contentRight, isA5 ? 19 : 26, { align: 'right' });

      const subClinicY = (isA5 ? 19 : 26) + clinicLines.length * (5 * scale);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8 * scale);
      doc.setTextColor(107, 114, 128);
      doc.text(clinicTagline, contentRight, subClinicY, { align: 'right' });
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.6 * scale);
      doc.text(
        `Rx: ${prescription.rxNumber} | UHID: ${prescription.patientUhid}`,
        contentRight,
        isA5 ? 36 : 46,
        { align: 'right' },
      );

      // Footer band
      if (tpl.showFooterBand) {
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(0, footerBandY, pageW, footerBandH, 'F');

        const pinX = isA5 ? 16.25 : 25.5;
        const pinY = footerBandY + footerBandH * 0.42;
        doc.setFillColor(255, 255, 255);
        doc.circle(pinX, pinY, isA5 ? 3.2 : 4.3, 'F');
        doc.triangle(
          pinX - (isA5 ? 2.7 : 3.6),
          pinY + 1.5,
          pinX + (isA5 ? 2.7 : 3.6),
          pinY + 1.5,
          pinX,
          pinY + (isA5 ? 5.2 : 7.2),
          'F',
        );
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(pinX - 0.6, pinY - 1.9, 1.2, 3.8, 'F');
        doc.rect(pinX - 1.9, pinY - 0.6, 3.8, 1.2, 'F');

        const textStartX = isA5 ? 26 : 38;
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2 * scale);
        doc.text(`${footerPrimaryLabel}:`, textStartX, footerBandY + footerBandH * 0.38);
        doc.setFont('helvetica', 'normal');
        const addrText = clinicSettings.address || clinicName;
        doc.text(
          doc.splitTextToSize(addrText, pageW - textStartX - 30)[0] || '',
          textStartX + (isA5 ? 21 : 25),
          footerBandY + footerBandH * 0.38,
        );

        doc.setFont('helvetica', 'bold');
        doc.text(`${footerSecondaryLabel}:`, textStartX, footerBandY + footerBandH * 0.72);
        doc.setFont('helvetica', 'normal');
        const labInfo = [clinicName, clinicSettings.email].filter(Boolean).join(' · ');
        doc.text(
          doc.splitTextToSize(labInfo, pageW - textStartX - 28)[0] || '',
          textStartX + (isA5 ? 19 : 23),
          footerBandY + footerBandH * 0.72,
        );

        // Bottom strip
        if (tpl.showLeftStripe) {
          doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
          doc.rect(isA5 ? 12 : 19.5, footerBandY + footerBandH, isA5 ? 8.5 : 12, bottomStripH, 'F');
        }
        doc.setTextColor(17, 24, 39);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9 * scale);
        doc.text(appointmentCallout, pageW * 0.56, pageH - bottomStripH * 0.35, { align: 'center' });
      }
      return;
    }

    if (isModern) {
      // Solid color header band
      const headerH = isA5 ? 30 : 36;
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.rect(0, 0, pageW, headerH, 'F');
      doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.rect(0, headerH, pageW, 2.2, 'F');

      let leftOffset = contentLeft;
      if (hasLogo && assets?.logoDataUrl) {
        try {
          const sz = isA5 ? 16 : 20;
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
          leftOffset += sz + 4;
        } catch {
          // Ignore
        }
      }

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15 * scale);
      doc.text((prescription.doctorName || 'Consultant Physician').toUpperCase(), leftOffset, isA5 ? 12 : 15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9 * scale);
      doc.text(buildDoctorSubtitle(data), leftOffset, isA5 ? 18 : 22);
      const regLine = buildRegLine(data, tpl.showRegNo);
      if (regLine) {
        doc.text(regLine, leftOffset, isA5 ? 23 : 28);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12 * scale);
      doc.text(clinicName, contentRight, isA5 ? 12 : 15, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8 * scale);
      doc.text(clinicTagline, contentRight, isA5 ? 18 : 22, { align: 'right' });
      doc.setFont('courier', 'normal');
      doc.text(`${prescription.rxNumber} · ${prescription.patientUhid}`, contentRight, isA5 ? 24 : 29, {
        align: 'right',
      });

      if (tpl.showFooterBand) {
        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(0, pageH - 18, pageW, 18, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8 * scale);
        doc.text(
          `${footerPrimaryLabel}: ${clinicSettings.address || clinicName}`,
          contentLeft,
          pageH - 11,
        );
        doc.text(appointmentCallout, contentLeft, pageH - 5.5);
      }
      return;
    }

    if (isExecutive) {
      // Formal double border
      doc.setDrawColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.setLineWidth(1.1);
      doc.rect(8, 8, pageW - 16, pageH - 16);
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setLineWidth(0.35);
      doc.rect(10.5, 10.5, pageW - 21, pageH - 21);

      // Centered header
      const centerX = pageW / 2;
      if (hasLogo && assets?.logoDataUrl) {
        try {
          doc.addImage(
            assets.logoDataUrl,
            getJsPdfImageFormat(assets.logoDataUrl),
            contentLeft,
            14,
            16,
            16,
            undefined,
            'FAST',
          );
        } catch {
          // Ignore
        }
      }
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setFont('times', 'bold');
      doc.setFontSize(14 * scale);
      doc.text(clinicName.toUpperCase(), centerX, 20, { align: 'center' });
      doc.setTextColor(75, 85, 99);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2 * scale);
      doc.text(clinicTagline, centerX, 25, { align: 'center' });

      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setLineWidth(0.5);
      doc.line(contentLeft, 29, contentRight, 29);

      doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.5 * scale);
      doc.text(prescription.doctorName || 'Consultant Physician', contentLeft, 36);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5 * scale);
      doc.setTextColor(75, 85, 99);
      const regLine = buildRegLine(data, tpl.showRegNo);
      doc.text(
        [buildDoctorSubtitle(data), regLine].filter(Boolean).join('  |  '),
        contentLeft,
        41,
      );
      doc.setFont('courier', 'normal');
      doc.text(`${prescription.rxNumber} · ${prescription.patientUhid}`, contentRight, 36, {
        align: 'right',
      });

      if (tpl.showFooterBand) {
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setLineWidth(0.35);
        doc.line(contentLeft, pageH - 25, contentRight, pageH - 25);
        doc.setTextColor(75, 85, 99);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8 * scale);
        doc.text(
          `${footerPrimaryLabel}: ${clinicSettings.address || clinicName}`,
          centerX,
          pageH - 19,
          { align: 'center' },
        );
        doc.text(appointmentCallout, centerX, pageH - 14, { align: 'center' });
      }
      return;
    }

    if (isCompact) {
      // Compact top accent bar + clean header
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.rect(0, 0, pageW, 4, 'F');
      doc.setTextColor(17, 24, 39);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13 * scale);
      doc.text(clinicName, contentLeft, 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8 * scale);
      doc.setTextColor(75, 85, 99);
      doc.text(
        `${prescription.doctorName} · ${buildDoctorSubtitle(data)}${buildRegLine(data, tpl.showRegNo) ? ` · ${buildRegLine(data, tpl.showRegNo)}` : ''}`,
        contentLeft,
        18,
      );
      doc.setFont('courier', 'normal');
      doc.text(`${prescription.rxNumber} | ${prescription.patientUhid}`, contentRight, 13, {
        align: 'right',
      });
      doc.setDrawColor(209, 213, 219);
      doc.setLineWidth(0.3);
      doc.line(contentLeft, 22, contentRight, 22);

      if (tpl.showFooterBand) {
        doc.setDrawColor(209, 213, 219);
        doc.line(contentLeft, pageH - 14, contentRight, pageH - 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5 * scale);
        doc.setTextColor(107, 114, 128);
        doc.text(
          `${clinicSettings.address || clinicName}  ·  ${appointmentCallout}`,
          pageW / 2,
          pageH - 8,
          { align: 'center' },
        );
      }
    }
  };

  drawChrome();

  // Patient Details Bar + Rx Symbol
  let y = isClassic ? (isA5 ? 46 : 61) : bodyStartY;

  const drawPatientAndRxHeader = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9 * scale);
    doc.setTextColor(55, 65, 81);
    doc.setDrawColor(107, 114, 128);
    doc.setLineWidth(0.28);

    const wName = contentWidth * 0.44;
    const wAge = contentWidth * 0.14;
    const wSex = contentWidth * 0.16;
    const x1 = contentLeft;
    const x2 = x1 + wName + 3;
    const x3 = x2 + wAge + 3;
    const x4 = x3 + wSex + 3;

    // Name
    doc.text('Name:', x1, y);
    doc.line(x1 + 11 * scale, y + 1, x1 + wName, y + 1);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 24, 39);
    doc.text(
      doc.splitTextToSize(prescription.patientName, wName - 12 * scale)[0] || '',
      x1 + 12 * scale,
      y - 0.3,
    );

    // Age
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text('Age:', x2, y);
    doc.line(x2 + 8 * scale, y + 1, x2 + wAge, y + 1);
    if (patient) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.text(`${patient.age}y`, x2 + 9 * scale, y - 0.3);
    }

    // Sex
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text('Sex:', x3, y);
    doc.line(x3 + 8 * scale, y + 1, x3 + wSex, y + 1);
    if (patient) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.text(patient.gender, x3 + 9 * scale, y - 0.3);
    }

    // Date
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text('Date:', x4, y);
    doc.line(x4 + 9 * scale, y + 1, contentRight, y + 1);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 24, 39);
    doc.text(prescription.visitDate, x4 + 10 * scale, y - 0.3);

    y += 14 * scale;

    // Classic serif Rx symbol
    doc.setFont('times', 'bold');
    doc.setFontSize(26 * scale);
    doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.text('Rx', contentLeft, y);

    if (isCustomLetterhead) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.5 * scale);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `${prescription.rxNumber} | UHID: ${prescription.patientUhid}`,
        contentRight,
        y - 2,
        { align: 'right' },
      );
    }

    y += 7 * scale;
  };

  drawPatientAndRxHeader();

  const ensureSpace = (needed: number) => {
    if (y + needed > maxBodyY) {
      doc.addPage();
      drawChrome();
      y = isClassic ? (isA5 ? 46 : 61) : bodyStartY;
      drawPatientAndRxHeader();
    }
  };

  // Draft warning banner
  if (prescription.status === 'draft') {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.35);
    doc.roundedRect(contentLeft, y - 4, contentWidth, 7.5 * scale, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8 * scale);
    doc.setTextColor(146, 64, 14);
    doc.text('DRAFT PRESCRIPTION — NOT YET FINALIZED', contentLeft + contentWidth / 2, y + 0.8, {
      align: 'center',
    });
    y += 9 * scale;
  }

  // Chief Complaint & Diagnosis
  if (tpl.showComplaintDiagnosis && (prescription.chiefComplaint || prescription.diagnosis)) {
    ensureSpace(14);
    doc.setFontSize(8.8 * scale);
    if (prescription.chiefComplaint) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(55, 65, 81);
      doc.text('Chief Complaint:', contentLeft, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(17, 24, 39);
      const ccLines = doc.splitTextToSize(prescription.chiefComplaint, contentWidth - 28 * scale);
      doc.text(ccLines, contentLeft + 27 * scale, y);
      y += Math.max(5 * scale, ccLines.length * (4.2 * scale) + 1.5);
    }
    if (prescription.diagnosis) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(55, 65, 81);
      doc.text('Diagnosis:', contentLeft, y);
      doc.setTextColor(17, 24, 39);
      const dxLines = doc.splitTextToSize(prescription.diagnosis, contentWidth - 20 * scale);
      doc.text(dxLines, contentLeft + 19 * scale, y);
      y += Math.max(5.5 * scale, dxLines.length * (4.2 * scale) + 2);
    }
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.25);
    doc.line(contentLeft, y - 1, contentRight, y - 1);
    y += 4 * scale;
  }

  // Medicines Table
  if (prescription.medicines.length > 0) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text('PRESCRIBED MEDICATIONS', contentLeft, y);
    y += 4.2 * scale;

    const colNum = contentLeft + 2;
    const colMed = contentLeft + 7 * scale;
    const colDose = contentLeft + contentWidth * 0.44;
    const colFreq = contentLeft + contentWidth * 0.62;
    const colDur = contentLeft + contentWidth * 0.81;

    doc.setFillColor(243, 246, 250);
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.25);
    doc.rect(contentLeft, y - 3.3, contentWidth, 6 * scale, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8 * scale);
    doc.setTextColor(55, 65, 81);
    doc.text('#', colNum, y + 0.6);
    doc.text('Medicine', colMed, y + 0.6);
    doc.text('Dosage', colDose, y + 0.6);
    doc.text('Frequency', colFreq, y + 0.6);
    doc.text('Duration', colDur, y + 0.6);
    y += 6 * scale;

    prescription.medicines.forEach((med, idx) => {
      const nameLines = doc.splitTextToSize(med.name, colDose - colMed - 3);
      const instrText = med.instructions ? `Note: ${med.instructions}` : '';
      const instrLines = instrText ? doc.splitTextToSize(instrText, contentWidth - 10) : [];
      const rowHeight =
        Math.max(5.8 * scale, nameLines.length * (4 * scale) + 1.8) +
        (instrLines.length > 0 ? instrLines.length * (3.6 * scale) + 1 : 0);

      ensureSpace(rowHeight + 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2 * scale);
      doc.setTextColor(107, 114, 128);
      doc.text(`${idx + 1}.`, colNum, y);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.text(nameLines, colMed, y);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(31, 41, 55);
      doc.text(doc.splitTextToSize(med.dosage || '—', contentWidth * 0.16)[0] || '', colDose, y);
      doc.text(doc.splitTextToSize(med.frequency || '—', contentWidth * 0.17)[0] || '', colFreq, y);
      doc.text(doc.splitTextToSize(med.duration || '—', contentWidth * 0.18)[0] || '', colDur, y);

      let nextY = y + Math.max(4.2 * scale, nameLines.length * (4 * scale));
      if (instrLines.length > 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5 * scale);
        doc.setTextColor(107, 114, 128);
        doc.text(instrLines, colMed, nextY + 0.4);
        nextY += instrLines.length * (3.6 * scale) + 0.8;
      }

      doc.setDrawColor(235, 238, 243);
      doc.setLineWidth(0.2);
      doc.line(contentLeft, nextY + 0.8, contentRight, nextY + 0.8);
      y = nextY + 4 * scale;
    });
    y += 1.5;
  }

  // Investigations & Procedures
  const sections: Array<{ label: string; items: string[] }> = [
    { label: 'Laboratory Tests', items: prescription.labTests },
    { label: 'Imaging', items: prescription.imagingTests },
    { label: 'Procedures', items: prescription.procedures },
  ].filter((s) => s.items.length > 0);

  if (sections.length > 0) {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text('INVESTIGATIONS & PROCEDURES', contentLeft, y);
    y += 4.5 * scale;

    for (const sec of sections) {
      const joined = sec.items.join('  •  ');
      const labelW = 30 * scale;
      const lines = doc.splitTextToSize(joined, contentWidth - labelW);
      ensureSpace(lines.length * (4 * scale) + 2.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2 * scale);
      doc.setTextColor(55, 65, 81);
      doc.text(`${sec.label}:`, contentLeft, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(17, 24, 39);
      doc.text(lines, contentLeft + labelW, y);
      y += lines.length * (4 * scale) + 2;
    }
    y += 1.5;
  }

  // Specialist / Department Referral
  const hasReferral = Boolean(
    prescription.referralDepartment?.trim() ||
      prescription.referralDoctor?.trim() ||
      prescription.referralNotes?.trim(),
  );
  if (hasReferral) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text('REFERRAL', contentLeft, y);
    y += 4.5 * scale;

    const refParts = [
      prescription.referralDepartment?.trim()
        ? `Department: ${prescription.referralDepartment.trim()}`
        : '',
      prescription.referralDoctor?.trim()
        ? `Referred Doctor: ${prescription.referralDoctor.trim()}`
        : '',
    ].filter(Boolean);

    if (refParts.length > 0) {
      const refHeaderLines = doc.splitTextToSize(refParts.join('  •  '), contentWidth);
      ensureSpace(refHeaderLines.length * (4 * scale) + 2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2 * scale);
      doc.setTextColor(17, 24, 39);
      doc.text(refHeaderLines, contentLeft, y);
      y += refHeaderLines.length * (4 * scale) + 1.5;
    }

    if (prescription.referralNotes?.trim()) {
      const refNoteLines = doc.splitTextToSize(
        `Reason / Notes: ${prescription.referralNotes.trim()}`,
        contentWidth,
      );
      ensureSpace(refNoteLines.length * (4 * scale) + 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.1 * scale);
      doc.setTextColor(31, 41, 55);
      doc.text(refNoteLines, contentLeft, y);
      y += refNoteLines.length * (4 * scale) + 2;
    }
    y += 1.5;
  }

  // Clinical Advice & Notes
  if (prescription.clinicalNotes) {
    const noteLines = doc.splitTextToSize(prescription.clinicalNotes, contentWidth);
    ensureSpace(noteLines.length * (4 * scale) + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text('CLINICAL ADVICE & NOTES', contentLeft, y);
    y += 4.5 * scale;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2 * scale);
    doc.setTextColor(31, 41, 55);
    doc.text(noteLines, contentLeft, y);
    y += noteLines.length * (4 * scale) + 3.5;
  }

  // Follow-up Date
  if (tpl.showFollowUp && prescription.followUpDate) {
    ensureSpace(8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(17, 24, 39);
    doc.text(`Next Follow-up Visit: ${prescription.followUpDate}`, contentLeft, y);
  }

  // Doctor Signature block
  if (tpl.showSignature) {
    const sigY = isCustomLetterhead
      ? pageH - Math.max(14, tpl.marginBottomMm) - 4
      : (tpl.showFooterBand ? footerBandY : pageH - 14) - 10;
    doc.setDrawColor(107, 114, 128);
    doc.setLineWidth(0.3);
    doc.line(contentRight - 46 * scale, sigY - 4.5, contentRight, sigY - 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8 * scale);
    doc.setTextColor(17, 24, 39);
    doc.text(prescription.doctorName, contentRight, sigY, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5 * scale);
    doc.setTextColor(107, 114, 128);
    doc.text(buildDoctorSubtitle(data), contentRight, sigY + 3.6 * scale, { align: 'right' });
  }

  const safeRx = prescription.rxNumber.replace(/[^A-Za-z0-9_-]/g, '_');
  const safeUhid = prescription.patientUhid.replace(/[^A-Za-z0-9_-]/g, '_');
  return { doc, filename: `${safeRx}_${safeUhid}.pdf` };
}

export function downloadPrescriptionPdf(data: PrescriptionDocumentData): void {
  const { doc, filename } = buildPrescriptionJsPdf(data);
  doc.save(filename);
}

export function createPrescriptionPdfBlob(data: PrescriptionDocumentData): {
  blob: Blob;
  filename: string;
} {
  const { doc, filename } = buildPrescriptionJsPdf(data);
  return { blob: doc.output('blob'), filename };
}

/**
 * Builds a self-contained HTML document matching the active Prescription Format
 * for isolated iframe printing (strictly escaped strings + validated raster data URLs).
 */
function buildStandalonePrescriptionHtml(data: PrescriptionDocumentData): string {
  const { prescription, patient, clinicSettings } = data;
  const tpl = resolveTemplate(data);
  const assets = data.assets;

  const isA5 = tpl.paperSize === 'A5';
  const pageW = isA5 ? '148mm' : '210mm';
  const pageH = isA5 ? '210mm' : '297mm';
  const primaryColor = safeHex(tpl.primaryColor, '#3f6ebc');
  const accentColor = safeHex(tpl.accentColor, '#171b2d');

  const clinicName = escapeHtml(
    tpl.headerTitle.trim() || clinicSettings.clinicName || 'Clinic Script Studio',
  );
  const clinicTagline = escapeHtml(
    tpl.headerSubtitle.trim() ||
      clinicSettings.senderLabel ||
      clinicSettings.clinicCode ||
      'Clinical Care',
  );
  const clinicAddress = escapeHtml(
    clinicSettings.address || clinicSettings.clinicName || 'Clinic Address',
  );
  const clinicLabLine = escapeHtml(
    [clinicSettings.clinicName, clinicSettings.email].filter(Boolean).join(' · ') ||
      'Clinic Script Studio',
  );
  const footerPrimaryLabel = escapeHtml(tpl.footerPrimaryLabel.trim() || 'Clinic Address');
  const footerSecondaryLabel = escapeHtml(tpl.footerSecondaryLabel.trim() || 'Clinic / Lab');
  const phoneCallout = tpl.appointmentCallout.trim()
    ? escapeHtml(tpl.appointmentCallout.trim())
    : clinicSettings.phone
      ? `To book an appointment / Contact Call - ${escapeHtml(clinicSettings.phone)}`
      : `${clinicName} — Authorized Clinical Prescription`;

  const doctorNameUpper = escapeHtml(
    (prescription.doctorName || 'Consultant Physician').toUpperCase(),
  );
  const doctorNameNormal = escapeHtml(prescription.doctorName || 'Consultant Physician');
  const doctorSubtitle = escapeHtml(buildDoctorSubtitle(data));
  const regLine = escapeHtml(buildRegLine(data, tpl.showRegNo));

  const patientName = escapeHtml(prescription.patientName);
  const patientUhid = escapeHtml(prescription.patientUhid);
  const patientAge = patient ? escapeHtml(`${patient.age} yrs`) : '';
  const patientSex = patient ? escapeHtml(patient.gender) : '';
  const visitDate = escapeHtml(prescription.visitDate);
  const rxNumber = escapeHtml(prescription.rxNumber);

  const bgImgUrl = isSafeRasterDataUrl(assets?.backgroundDataUrl) ? assets!.backgroundDataUrl : null;
  const logoImgUrl = isSafeRasterDataUrl(assets?.logoDataUrl) ? assets!.logoDataUrl : null;

  const isCustomLetterhead = tpl.preset === 'custom-letterhead';
  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';

  const medicinesHtml =
    prescription.medicines.length > 0
      ? `
        <div class="section">
          <div class="section-title">Prescribed Medications</div>
          <table class="med-table">
            <thead>
              <tr>
                <th style="width:24px;text-align:center;">#</th>
                <th>Medicine</th>
                <th style="width:18%;">Dosage</th>
                <th style="width:20%;">Frequency</th>
                <th style="width:18%;">Duration</th>
              </tr>
            </thead>
            <tbody>
              ${prescription.medicines
                .map(
                  (m, idx) => `
                <tr>
                  <td style="text-align:center;color:#6b7280;">${idx + 1}</td>
                  <td>
                    <div class="med-name">${escapeHtml(m.name)}</div>
                    ${m.instructions ? `<div class="med-note">${escapeHtml(m.instructions)}</div>` : ''}
                  </td>
                  <td>${escapeHtml(m.dosage || '—')}</td>
                  <td>${escapeHtml(m.frequency || '—')}</td>
                  <td>${escapeHtml(m.duration || '—')}</td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : '';

  const invParts = [
    prescription.labTests.length > 0
      ? `<div><strong>Laboratory Tests:</strong> ${prescription.labTests.map(escapeHtml).join(' • ')}</div>`
      : '',
    prescription.imagingTests.length > 0
      ? `<div><strong>Imaging:</strong> ${prescription.imagingTests.map(escapeHtml).join(' • ')}</div>`
      : '',
    prescription.procedures.length > 0
      ? `<div><strong>Procedures:</strong> ${prescription.procedures.map(escapeHtml).join(' • ')}</div>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const investigationsHtml = invParts
    ? `<div class="section"><div class="section-title">Investigations &amp; Procedures</div><div class="inv-list">${invParts}</div></div>`
    : '';

  const refPartsHtml = [
    prescription.referralDepartment?.trim()
      ? `<div><strong>Referred Department:</strong> ${escapeHtml(prescription.referralDepartment.trim())}</div>`
      : '',
    prescription.referralDoctor?.trim()
      ? `<div><strong>Referred Doctor:</strong> ${escapeHtml(prescription.referralDoctor.trim())}</div>`
      : '',
    prescription.referralNotes?.trim()
      ? `<div><strong>Referral Notes:</strong> ${escapeHtml(prescription.referralNotes.trim())}</div>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const referralHtml = refPartsHtml
    ? `<div class="section"><div class="section-title">Referral</div><div class="inv-list">${refPartsHtml}</div></div>`
    : '';

  const clinicalNotesHtml = prescription.clinicalNotes
    ? `<div class="section"><div class="section-title">Clinical Advice &amp; Notes</div><p class="notes">${escapeHtml(prescription.clinicalNotes)}</p></div>`
    : '';

  const followUpHtml =
    tpl.showFollowUp && prescription.followUpDate
      ? `<div class="followup">Next Follow-up Visit: <span>${escapeHtml(prescription.followUpDate)}</span></div>`
      : '';

  const draftHtml =
    prescription.status === 'draft'
      ? `<div class="draft-banner">DRAFT PRESCRIPTION — NOT YET FINALIZED</div>`
      : '';

  const assessmentHtml =
    tpl.showComplaintDiagnosis && (prescription.chiefComplaint || prescription.diagnosis)
      ? `<div class="assessment">
          ${prescription.chiefComplaint ? `<div><span class="lbl">Chief Complaint:</span> ${escapeHtml(prescription.chiefComplaint)}</div>` : ''}
          ${prescription.diagnosis ? `<div><span class="lbl">Diagnosis:</span> <strong>${escapeHtml(prescription.diagnosis)}</strong></div>` : ''}
        </div>`
      : '';

  const signatureHtml = tpl.showSignature
    ? `<div class="signature-wrap">
        <div class="signature">
          <div class="sig-line">${doctorNameNormal}</div>
          <div class="sig-sub">${doctorSubtitle}</div>
        </div>
      </div>`
    : '';

  const bgHtml = bgImgUrl
    ? `<img src="${bgImgUrl}" alt="" class="bg-letterhead" style="opacity:${(tpl.backgroundOpacity / 100).toFixed(2)};" />`
    : '';

  const contentPadding = isCustomLetterhead
    ? `${tpl.marginTopMm}mm ${tpl.marginRightMm}mm ${tpl.marginBottomMm}mm ${tpl.marginLeftMm}mm`
    : isClassic
      ? isA5
        ? '13mm 10mm 30mm 35mm'
        : '18mm 12mm 38mm 51mm'
      : isModern
        ? isA5
          ? '36mm 11mm 22mm 11mm'
          : '44mm 15mm 24mm 15mm'
        : isExecutive
          ? isA5
            ? '14mm 14mm 24mm 14mm'
            : '16mm 18mm 28mm 18mm'
          : '10mm 11mm 18mm 11mm';

  const classicChromeHtml = isClassic
    ? `
      ${tpl.showLeftStripe ? '<div class="navy-stripe"></div>' : ''}
      ${
        tpl.showEmblem
          ? `<div class="hex-badge">
              <svg viewBox="0 0 120 138" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
                <polygon points="60,3 116,35 116,103 60,135 4,103 4,35" fill="#ffffff" />
                <polygon points="60,8 111,38 111,100 60,130 9,100 9,38" fill="${primaryColor}" />
                ${
                  logoImgUrl
                    ? ''
                    : `<path d="M51 34h8v14h4V37h8v13c9-2 17 5 17 15 0 15-15 26-28 38C47 91 32 80 32 65c0-10 8-17 17-15V34z" fill="#ffffff" />
                       <path d="M46 58c8 5 15 11 22 20" stroke="${primaryColor}" stroke-width="3.2" stroke-linecap="round" fill="none" />`
                }
              </svg>
              ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="hex-logo" />` : ''}
            </div>`
          : ''
      }
      ${
        tpl.showWatermark
          ? `<svg class="watermark" viewBox="0 0 200 220" xmlns="http://www.w3.org/2000/svg">
              <path d="M84 22h16v28h10V28h16v26c20-4 38 11 38 34 0 34-34 60-64 88C70 148 36 122 36 88c0-23 18-38 38-34V22z" fill="none" stroke="${accentColor}" stroke-width="6" stroke-linejoin="round" />
              <path d="M68 86c20 12 36 28 52 50" fill="none" stroke="${accentColor}" stroke-width="5" stroke-linecap="round" />
              <path d="M100 72c-8 14-14 30-16 48" fill="none" stroke="${accentColor}" stroke-width="4" stroke-linecap="round" />
            </svg>`
          : ''
      }
    `
    : '';

  const modernBannerHtml = isModern
    ? `<div class="modern-banner">
        <div class="modern-left">
          ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="header-logo" />` : ''}
          <div>
            <h1 class="doctor-name-white">${doctorNameUpper}</h1>
            <div class="doctor-meta-white">${doctorSubtitle}${regLine ? ` · ${regLine}` : ''}</div>
          </div>
        </div>
        <div class="clinic-brand-white">
          <div class="clinic-name-white">${clinicName}</div>
          <div class="clinic-tag-white">${clinicTagline}</div>
          <div class="rx-ref-white">${rxNumber} · ${patientUhid}</div>
        </div>
      </div>`
    : '';

  const executiveFrameHtml = isExecutive ? `<div class="exec-frame"></div>` : '';
  const compactBarHtml = isCompact ? `<div class="compact-top-bar"></div>` : '';

  const inlineHeaderHtml = isClassic
    ? `<div class="header">
        <div>
          <h1 class="doctor-name">${doctorNameUpper}</h1>
          <div class="doctor-meta">
            <div>${doctorSubtitle}</div>
            ${regLine ? `<div>${regLine}</div>` : ''}
          </div>
        </div>
        <div class="clinic-brand">
          <div class="clinic-name">${clinicName}</div>
          <div class="clinic-tag">${clinicTagline}</div>
          <div class="rx-ref">${rxNumber} · ${patientUhid}</div>
        </div>
      </div>`
    : isExecutive
      ? `<div class="exec-header">
          <div class="exec-clinic-row">
            ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="header-logo-sm" />` : ''}
            <div>
              <div class="exec-clinic">${clinicName}</div>
              <div class="clinic-tag">${clinicTagline}</div>
            </div>
          </div>
          <div class="exec-doc-row">
            <div>
              <div class="exec-doc">${doctorNameNormal}</div>
              <div class="doctor-meta">${doctorSubtitle}${regLine ? ` | ${regLine}` : ''}</div>
            </div>
            <div class="rx-ref">${rxNumber} · ${patientUhid}</div>
          </div>
        </div>`
      : isCompact
        ? `<div class="compact-header">
            <div class="compact-left">
              ${logoImgUrl ? `<img src="${logoImgUrl}" alt="" class="header-logo-sm" />` : ''}
              <div>
                <div class="clinic-name">${clinicName}</div>
                <div class="doctor-meta">${doctorNameNormal} · ${doctorSubtitle}${regLine ? ` · ${regLine}` : ''}</div>
              </div>
            </div>
            <div class="rx-ref">${rxNumber} · ${patientUhid}</div>
          </div>`
        : isCustomLetterhead && logoImgUrl && !bgImgUrl
          ? `<div style="display:flex;justify-content:flex-end;margin-bottom:4mm;"><img src="${logoImgUrl}" alt="" class="header-logo-sm" /></div>`
          : '';

  const footerHtml =
    !isCustomLetterhead && tpl.showFooterBand
      ? isClassic
        ? `<div class="footer-band">
            <div class="footer-pin">
              <svg width="22" height="26" viewBox="0 0 24 28" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 1C6.5 1 2 5.4 2 10.9c0 7.2 10 16.1 10 16.1s10-8.9 10-16.1C22 5.4 17.5 1 12 1z" fill="#ffffff" />
                <path d="M10.7 6.5h2.6v3.2h3.2v2.6h-3.2v3.2h-2.6v-3.2H7.5V9.7h3.2V6.5z" fill="${primaryColor}" />
              </svg>
            </div>
            <div class="footer-text">
              <div><strong>${footerPrimaryLabel}:</strong> ${clinicAddress}</div>
              <div><strong>${footerSecondaryLabel}:</strong> ${clinicLabLine}</div>
            </div>
          </div>
          <div class="bottom-strip">${phoneCallout}</div>`
        : `<div class="simple-footer ${isModern ? 'simple-footer-dark' : ''}">
            <div><strong>${footerPrimaryLabel}:</strong> ${clinicAddress}</div>
            <div>${phoneCallout}</div>
          </div>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${rxNumber} — ${patientName}</title>
<style>
  @page { size: ${tpl.paperSize} portrait; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body {
    margin: 0; padding: 0; width: ${pageW}; height: ${pageH};
    background: #ffffff; color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: ${isA5 ? '8pt' : '9.2pt'};
  }
  .page { position: relative; width: ${pageW}; min-height: ${pageH}; background: #ffffff; overflow: hidden; }
  .bg-letterhead { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; pointer-events: none; }
  .navy-stripe { position: absolute; top: 0; bottom: 0; left: ${isA5 ? '12mm' : '19.5mm'}; width: ${isA5 ? '8.5mm' : '12mm'}; background: ${accentColor}; z-index: 1; }
  .hex-badge { position: absolute; top: ${isA5 ? '12mm' : '15mm'}; left: ${isA5 ? '2.5mm' : '5.5mm'}; width: ${isA5 ? '28mm' : '40mm'}; height: ${isA5 ? '32mm' : '46mm'}; z-index: 3; }
  .hex-logo { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 52%; height: 52%; object-fit: contain; border-radius: 4px; background: #fff; padding: 2px; }
  .watermark { position: absolute; top: 36%; left: 36%; width: 46%; opacity: 0.065; z-index: 1; pointer-events: none; }
  .modern-banner { position: absolute; top: 0; left: 0; right: 0; height: ${isA5 ? '30mm' : '36mm'}; background: ${primaryColor}; border-bottom: 2.2mm solid ${accentColor}; padding: 0 ${isA5 ? '11mm' : '15mm'}; display: flex; align-items: center; justify-content: space-between; gap: 6mm; z-index: 3; color: #ffffff; }
  .modern-left { display: flex; align-items: center; gap: 4mm; }
  .header-logo { width: ${isA5 ? '15mm' : '19mm'}; height: ${isA5 ? '15mm' : '19mm'}; object-fit: contain; background: #ffffff; border-radius: 2mm; padding: 1mm; }
  .header-logo-sm { width: ${isA5 ? '11mm' : '14mm'}; height: ${isA5 ? '11mm' : '14mm'}; object-fit: contain; }
  .doctor-name-white { margin: 0; font-size: ${isA5 ? '12.5pt' : '15pt'}; font-weight: 800; color: #ffffff; }
  .doctor-meta-white { margin-top: 1mm; font-size: ${isA5 ? '7.5pt' : '8.8pt'}; opacity: 0.9; }
  .clinic-brand-white { text-align: right; }
  .clinic-name-white { font-size: ${isA5 ? '10.5pt' : '12.5pt'}; font-weight: 800; }
  .clinic-tag-white { font-size: ${isA5 ? '7pt' : '8pt'}; opacity: 0.88; }
  .rx-ref-white { margin-top: 1.5mm; font-family: ui-monospace, monospace; font-size: 7.2pt; opacity: 0.9; }
  .exec-frame { position: absolute; inset: 8mm; border: 1.1mm solid ${accentColor}; outline: 0.35mm solid ${primaryColor}; outline-offset: -3mm; pointer-events: none; z-index: 1; }
  .exec-header { border-bottom: 0.45mm solid ${primaryColor}; padding-bottom: 3mm; margin-bottom: 4mm; }
  .exec-clinic-row { display: flex; align-items: center; justify-content: center; gap: 3mm; text-align: center; padding-bottom: 2.5mm; border-bottom: 0.3mm solid #e5e7eb; }
  .exec-clinic { font-family: Georgia, serif; font-size: ${isA5 ? '12pt' : '14.5pt'}; font-weight: 700; color: ${primaryColor}; letter-spacing: 0.04em; text-transform: uppercase; }
  .exec-doc-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 2.5mm; }
  .exec-doc { font-size: ${isA5 ? '10.5pt' : '12.5pt'}; font-weight: 700; color: #111827; }
  .compact-top-bar { position: absolute; top: 0; left: 0; right: 0; height: 3.5mm; background: ${primaryColor}; z-index: 2; }
  .compact-header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 2.5mm; border-bottom: 0.3mm solid #d1d5db; margin-bottom: 3mm; }
  .compact-left { display: flex; align-items: center; gap: 3mm; }
  .content { position: relative; z-index: 2; padding: ${contentPadding}; min-height: ${pageH}; display: flex; flex-direction: column; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; }
  .doctor-name { font-size: ${isA5 ? '13.5pt' : '17pt'}; font-weight: 800; letter-spacing: -0.01em; color: #111827; line-height: 1.15; margin: 0; }
  .doctor-meta { margin-top: 1.5mm; font-size: ${isA5 ? '7.8pt' : '9.2pt'}; color: #4b5563; line-height: 1.35; }
  .clinic-brand { text-align: right; max-width: 44%; }
  .clinic-name { font-size: ${isA5 ? '10.5pt' : '13pt'}; font-weight: 800; color: ${primaryColor}; line-height: 1.15; }
  .clinic-tag { margin-top: 0.8mm; font-size: ${isA5 ? '7pt' : '8pt'}; color: #6b7280; }
  .rx-ref { margin-top: 2mm; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 7.2pt; color: #4b5563; }
  .patient-row { margin-top: ${isClassic ? (isA5 ? '6mm' : '10mm') : '3mm'}; display: flex; align-items: baseline; gap: 2.8mm; font-size: ${isA5 ? '8pt' : '9.2pt'}; color: #374151; }
  .field { display: flex; align-items: baseline; gap: 1.2mm; }
  .field-name { flex: 1 1 45%; }
  .field-age { flex: 0 0 15%; }
  .field-sex { flex: 0 0 17%; }
  .field-date { flex: 0 0 23%; }
  .field-line { flex: 1; border-bottom: 0.35mm solid #6b7280; padding: 0 1mm 0.3mm; font-weight: 600; color: #111827; min-height: 4mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rx-row { display: flex; align-items: baseline; justify-content: space-between; margin-top: ${isA5 ? '4mm' : '6mm'}; }
  .rx-symbol { font-family: Georgia, "Times New Roman", serif; font-size: ${isA5 ? '21pt' : '27pt'}; font-weight: 700; color: ${accentColor}; line-height: 1; }
  .draft-banner { margin-top: 3mm; padding: 1.6mm 3mm; background: #fffbeb; border: 0.35mm solid #f59e0b; border-radius: 1.5mm; color: #92400e; font-size: 8pt; font-weight: 700; text-align: center; letter-spacing: 0.05em; }
  .assessment { margin-top: 3.5mm; padding-bottom: 2.5mm; border-bottom: 0.25mm solid #e5e7eb; font-size: ${isA5 ? '7.8pt' : '8.8pt'}; line-height: 1.42; }
  .assessment .lbl { font-weight: 600; color: #4b5563; }
  .section { margin-top: 4mm; }
  .section-title { font-size: ${isA5 ? '7.2pt' : '8pt'}; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: ${primaryColor}; margin-bottom: 1.8mm; }
  .med-table { width: 100%; border-collapse: collapse; font-size: ${isA5 ? '7.6pt' : '8.5pt'}; }
  .med-table th { background: #f3f6fa; border-top: 0.25mm solid #d1d5db; border-bottom: 0.35mm solid #d1d5db; padding: 1.5mm 1.8mm; text-align: left; font-weight: 700; color: #374151; }
  .med-table td { padding: 1.8mm; border-bottom: 0.2mm solid #e5e7eb; vertical-align: top; }
  .med-name { font-weight: 600; color: #111827; }
  .med-note { margin-top: 0.5mm; font-size: 7.4pt; color: #6b7280; font-style: italic; }
  .inv-list { font-size: ${isA5 ? '7.6pt' : '8.5pt'}; line-height: 1.48; color: #111827; }
  .notes { margin: 0; font-size: ${isA5 ? '7.6pt' : '8.5pt'}; line-height: 1.48; color: #1f2937; white-space: pre-wrap; }
  .followup { margin-top: 4mm; font-size: ${isA5 ? '8pt' : '8.8pt'}; font-weight: 700; color: #111827; }
  .followup span { font-family: ui-monospace, monospace; }
  .signature-wrap { margin-top: auto; padding-top: 6mm; display: flex; justify-content: flex-end; }
  .signature { width: 48mm; text-align: right; }
  .sig-line { border-top: 0.35mm solid #6b7280; padding-top: 1.2mm; font-size: ${isA5 ? '8pt' : '8.8pt'}; font-weight: 700; color: #111827; }
  .sig-sub { font-size: 7.4pt; color: #6b7280; }
  .footer-band { position: absolute; left: 0; right: 0; bottom: ${isA5 ? '10mm' : '14mm'}; height: ${isA5 ? '15mm' : '19mm'}; background: ${primaryColor}; z-index: 3; display: flex; align-items: center; padding: 0 10mm 0 ${isA5 ? '26mm' : '38mm'}; color: #ffffff; }
  .footer-pin { position: absolute; left: ${isA5 ? '12mm' : '19.5mm'}; width: ${isA5 ? '8.5mm' : '12mm'}; display: flex; justify-content: center; align-items: center; }
  .footer-text { font-size: ${isA5 ? '7.2pt' : '8.4pt'}; line-height: 1.4; }
  .bottom-strip { position: absolute; left: 0; right: 0; bottom: 0; height: ${isA5 ? '10mm' : '14mm'}; display: flex; align-items: center; justify-content: center; padding-left: ${isA5 ? '16mm' : '24mm'}; font-size: ${isA5 ? '7.8pt' : '9pt'}; color: #111827; z-index: 2; }
  .simple-footer { position: absolute; left: 0; right: 0; bottom: 0; padding: 3.5mm 14mm; border-top: 0.35mm solid ${primaryColor}; text-align: center; font-size: 7.6pt; color: #4b5563; line-height: 1.45; z-index: 3; background: rgba(255,255,255,0.95); }
  .simple-footer-dark { background: ${accentColor}; color: #ffffff; border-top: none; text-align: left; }
</style>
</head>
<body>
  <div class="page">
    ${bgHtml}
    ${classicChromeHtml}
    ${modernBannerHtml}
    ${executiveFrameHtml}
    ${compactBarHtml}

    <div class="content">
      ${inlineHeaderHtml}

      <div class="patient-row">
        <div class="field field-name"><span>Name:</span><span class="field-line">${patientName}</span></div>
        <div class="field field-age"><span>Age:</span><span class="field-line">${patientAge}</span></div>
        <div class="field field-sex"><span>Sex:</span><span class="field-line">${patientSex}</span></div>
        <div class="field field-date"><span>Date:</span><span class="field-line">${visitDate}</span></div>
      </div>

      <div class="rx-row">
        <div class="rx-symbol">Rx</div>
        ${isCustomLetterhead ? `<div class="rx-ref">${rxNumber} · ${patientUhid}</div>` : ''}
      </div>

      ${draftHtml}
      ${assessmentHtml}
      ${medicinesHtml}
      ${investigationsHtml}
      ${referralHtml}
      ${clinicalNotesHtml}
      ${followUpHtml}
      ${signatureHtml}
    </div>

    ${footerHtml}
  </div>
</body>
</html>`;
}

/**
 * Prints ONLY the standalone prescription sheet via a hidden isolated iframe,
 * honoring the Admin's active saved Prescription Format.
 */
export function printPrescriptionOnly(data: PrescriptionDocumentData): void {
  const html = buildStandalonePrescriptionHtml(data);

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
