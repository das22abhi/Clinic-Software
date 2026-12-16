import type {
  ClinicSettingsRecord,
  PatientRecord,
  PrescriptionDispatchRecord,
  PrescriptionRecord,
} from '../types/clinic';

/**
 * Strips non-digit characters (preserving leading country code digits) for wa.me links.
 */
export function normalizePhoneForWhatsApp(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  return digits;
}

/**
 * Keeps digits and leading '+' for tel:/sms: URIs.
 */
export function normalizePhoneForSms(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return digits ? `${hasPlus ? '+' : ''}${digits}` : '';
}

/**
 * Formats a complete, human-readable prescription message for WhatsApp, SMS, Email,
 * Web Share, or Clipboard sharing (for Admin / Doctor use only).
 */
export function buildPrescriptionShareText(
  prescription: PrescriptionRecord,
  clinicSettings?: ClinicSettingsRecord | null,
  patient?: PatientRecord | null,
): string {
  const clinicName = clinicSettings?.clinicName?.trim() || 'Clinic Script Studio';
  const lines: string[] = [];

  lines.push(`*${clinicName}* — Digital Prescription`);
  lines.push(`Rx No: ${prescription.rxNumber} | Date: ${prescription.visitDate}`);
  const ageSex = patient
    ? ` (${patient.age > 0 ? `${patient.age}y` : ''}${patient.age > 0 && patient.gender ? ' / ' : ''}${patient.gender || ''})`.replace(' ()', '')
    : '';
  lines.push(`Patient: ${prescription.patientName}${ageSex} | UHID: ${prescription.patientUhid}`);
  if (prescription.doctorName) {
    lines.push(`Doctor: ${prescription.doctorName}`);
  }

  if (prescription.chiefComplaint?.trim()) {
    lines.push('');
    lines.push(`Chief Complaint: ${prescription.chiefComplaint.trim()}`);
  }
  if (prescription.diagnosis?.trim()) {
    lines.push(`Diagnosis: ${prescription.diagnosis.trim()}`);
  }

  if (prescription.medicines.length > 0) {
    lines.push('');
    lines.push('Medicines (Rx):');
    prescription.medicines.forEach((m, idx) => {
      const regimen = [m.dosage, m.frequency, m.duration].filter(Boolean).join(' | ');
      const instr = m.instructions ? ` — ${m.instructions}` : '';
      lines.push(`${idx + 1}. ${m.name}${regimen ? ` (${regimen})` : ''}${instr}`);
    });
  }

  if (prescription.labTests.length > 0) {
    lines.push('');
    lines.push(`Lab Tests: ${prescription.labTests.join(', ')}`);
  }

  if (prescription.imagingTests.length > 0) {
    lines.push(`Imaging: ${prescription.imagingTests.join(', ')}`);
  }

  if (prescription.procedures.length > 0) {
    lines.push(`Procedures: ${prescription.procedures.join(', ')}`);
  }

  if (
    prescription.referralDepartment?.trim() ||
    prescription.referralDoctor?.trim() ||
    prescription.referralNotes?.trim()
  ) {
    lines.push('');
    const refTarget = [
      prescription.referralDepartment?.trim()
        ? `Dept: ${prescription.referralDepartment.trim()}`
        : '',
      prescription.referralDoctor?.trim() ? `Doctor: ${prescription.referralDoctor.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    lines.push(`Referral: ${refTarget || 'Specialist Consultation'}`);
    if (prescription.referralNotes?.trim()) {
      lines.push(`Referral Notes: ${prescription.referralNotes.trim()}`);
    }
  }

  if (prescription.clinicalNotes?.trim()) {
    lines.push('');
    lines.push(`Advice / Notes: ${prescription.clinicalNotes.trim()}`);
  }

  if (prescription.followUpDate?.trim()) {
    lines.push('');
    lines.push(`Follow-Up Date: ${prescription.followUpDate.trim()}`);
  }

  if (clinicSettings?.phone?.trim()) {
    lines.push('');
    lines.push(`Clinic Contact: ${clinicSettings.phone.trim()}`);
  }

  return lines.join('\n');
}

/**
 * Formats a privacy-safe operational prescription readiness notice for Receptionists
 * (strictly ZERO clinical details such as diagnosis, medicines, or notes).
 */
export function buildDispatchNoticeText(
  dispatch: PrescriptionDispatchRecord,
  clinicSettings?: ClinicSettingsRecord | null,
): string {
  const clinicName = clinicSettings?.clinicName?.trim() || 'Clinic Script Studio';
  const lines = [
    `Hello ${dispatch.patientName},`,
    `Your prescription (${dispatch.rxNumber}) from ${dispatch.doctorName || 'your consulting doctor'} dated ${dispatch.visitDate} is ready at ${clinicName}.`,
    `UHID: ${dispatch.patientUhid}`,
  ];
  if (clinicSettings?.address?.trim()) {
    lines.push(`Address: ${clinicSettings.address.trim()}`);
  }
  if (clinicSettings?.phone?.trim()) {
    lines.push(`For assistance or appointments, call: ${clinicSettings.phone.trim()}`);
  }
  return lines.join('\n');
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const digits = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildSmsUrl(phone: string, text: string): string {
  const cleanPhone = normalizePhoneForSms(phone);
  const encoded = encodeURIComponent(text);
  return cleanPhone ? `sms:${cleanPhone}?body=${encoded}` : `sms:?body=${encoded}`;
}

export function buildMailtoUrl(email: string, subject: string, body: string): string {
  const cleanEmail = email.trim();
  const params = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return `mailto:${encodeURIComponent(cleanEmail)}?${params}`;
}
