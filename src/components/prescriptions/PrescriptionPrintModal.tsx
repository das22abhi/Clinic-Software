import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  Check,
  Copy,
  Download,
  Mail,
  MessageSquare,
  Printer,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { db } from '../../lib/firebase';
import {
  fetchDocumentTemplate,
  getDefaultDocumentTemplate,
  recordAuditLog,
} from '../../lib/clinicService';
import {
  createPrescriptionPdfBlob,
  downloadPrescriptionPdf,
  printPrescriptionOnly,
  type PrescriptionDocumentData,
} from '../../lib/prescriptionPdf';
import {
  buildMailtoUrl,
  buildPrescriptionShareText,
  buildSmsUrl,
  buildWhatsAppUrl,
} from '../../lib/prescriptionShare';
import {
  isSafeRasterDataUrl,
  loadTemplateAssetBundle,
  type TemplateAssetBundle,
} from '../../lib/templateAssets';
import type {
  DocumentTemplateConfig,
  PatientRecord,
  PrescriptionRecord,
} from '../../types/clinic';

interface PrescriptionPrintModalProps {
  prescription: PrescriptionRecord | null;
  patient?: PatientRecord | null;
  initialShowShare?: boolean;
  onClose: () => void;
}

export function PrescriptionPreviewSheet({ data }: { data: PrescriptionDocumentData }) {
  const {
    prescription,
    patient,
    clinicSettings,
    doctorDepartment,
    doctorSpecialization,
    doctorLicenseNumber,
    assets,
  } = data;

  const tpl = data.template || getDefaultDocumentTemplate('prescription');
  const primaryColor = tpl.primaryColor || '#3f6ebc';
  const accentColor = tpl.accentColor || '#171b2d';
  const isDraft = prescription.status === 'draft';
  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';
  const isCustomLetterhead = tpl.preset === 'custom-letterhead';

  const bgUrl = isSafeRasterDataUrl(assets?.backgroundDataUrl) ? assets!.backgroundDataUrl : null;
  const logoUrl = isSafeRasterDataUrl(assets?.logoDataUrl) ? assets!.logoDataUrl : null;

  const doctorSubtitle =
    [doctorSpecialization?.trim(), doctorDepartment?.trim()].filter(Boolean).join(' · ') ||
    'Consultant Physician';
  const regLine =
    tpl.showRegNo && doctorLicenseNumber?.trim() ? `Reg. No. ${doctorLicenseNumber.trim()}` : '';
  const clinicName =
    tpl.headerTitle.trim() || clinicSettings.clinicName || 'Clinic Script Studio';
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

  const hasInvestigations =
    prescription.labTests.length > 0 ||
    prescription.imagingTests.length > 0 ||
    prescription.procedures.length > 0;

  // Approximate mm-to-percent padding for custom letterhead preview
  const pageMmW = tpl.paperSize === 'A5' ? 148 : 210;
  const pageMmH = tpl.paperSize === 'A5' ? 210 : 297;
  const customPadStyle: React.CSSProperties | undefined = isCustomLetterhead
    ? {
        paddingTop: `${(tpl.marginTopMm / pageMmH) * 100}%`,
        paddingBottom: `${(tpl.marginBottomMm / pageMmH) * 100}%`,
        paddingLeft: `${(tpl.marginLeftMm / pageMmW) * 100}%`,
        paddingRight: `${(tpl.marginRightMm / pageMmW) * 100}%`,
      }
    : undefined;

  return (
    <div className="relative bg-white text-slate-900 w-full aspect-[210/297] min-h-[680px] shadow-sm border border-slate-200 overflow-hidden flex flex-col">
      {/* Uploaded Background Letterhead Image */}
      {bgUrl && (
        <img
          src={bgUrl}
          alt="Uploaded clinic letterhead"
          className="absolute inset-0 w-full h-full object-cover z-0 pointer-events-none"
          style={{ opacity: tpl.backgroundOpacity / 100 }}
        />
      )}

      {/* CLASSIC STRIPE CHROME */}
      {isClassic && (
        <>
          {tpl.showLeftStripe && (
            <div
              className="absolute top-0 bottom-0 left-[9.2%] w-[5.7%] z-10 pointer-events-none"
              style={{ backgroundColor: accentColor }}
              aria-hidden="true"
            />
          )}

          {tpl.showEmblem && (
            <div className="absolute top-[5%] left-[2.6%] w-[19%] z-20 pointer-events-none">
              <svg
                className="w-full h-auto"
                viewBox="0 0 120 138"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <polygon points="60,3 116,35 116,103 60,135 4,103 4,35" fill="#ffffff" />
                <polygon points="60,8 111,38 111,100 60,130 9,100 9,38" fill={primaryColor} />
                {!logoUrl && (
                  <>
                    <path
                      d="M51 34h8v14h4V37h8v13c9-2 17 5 17 15 0 15-15 26-28 38C47 91 32 80 32 65c0-10 8-17 17-15V34z"
                      fill="#ffffff"
                    />
                    <path
                      d="M46 58c8 5 15 11 22 20"
                      stroke={primaryColor}
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </>
                )}
              </svg>
              {logoUrl && (
                <img
                  src={logoUrl}
                  alt="Clinic logo"
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[52%] h-[52%] object-contain rounded bg-white p-0.5"
                />
              )}
            </div>
          )}

          {tpl.showWatermark && (
            <svg
              className="absolute top-[36%] left-[36%] w-[46%] opacity-[0.06] z-0 pointer-events-none"
              viewBox="0 0 200 220"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M84 22h16v28h10V28h16v26c20-4 38 11 38 34 0 34-34 60-64 88C70 148 36 122 36 88c0-23 18-38 38-34V22z"
                fill="none"
                stroke={accentColor}
                strokeWidth="6"
                strokeLinejoin="round"
              />
              <path
                d="M68 86c20 12 36 28 52 50"
                fill="none"
                stroke={accentColor}
                strokeWidth="5"
                strokeLinecap="round"
              />
              <path
                d="M100 72c-8 14-14 30-16 48"
                fill="none"
                stroke={accentColor}
                strokeWidth="4"
                strokeLinecap="round"
              />
            </svg>
          )}
        </>
      )}

      {/* MODERN HEADER BANNER */}
      {isModern && (
        <div
          className="relative z-20 px-6 py-4 text-white flex items-center justify-between gap-4 border-b-4"
          style={{ backgroundColor: primaryColor, borderBottomColor: accentColor }}
        >
          <div className="flex items-center gap-3 min-w-0">
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Clinic logo"
                className="w-11 h-11 object-contain bg-white rounded p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-base font-extrabold uppercase tracking-tight truncate">
                {prescription.doctorName}
              </div>
              <div className="text-[11px] text-white/90 truncate">
                {doctorSubtitle}
                {regLine ? ` · ${regLine}` : ''}
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-bold">{clinicName}</div>
            <div className="text-[10px] text-white/85">{clinicTagline}</div>
            <div className="text-[10px] font-mono text-white/90 mt-0.5">
              {prescription.rxNumber} · {prescription.patientUhid}
            </div>
          </div>
        </div>
      )}

      {/* EXECUTIVE BORDERED FRAME */}
      {isExecutive && (
        <div
          className="absolute inset-3 pointer-events-none z-10 border-2"
          style={{ borderColor: accentColor, boxShadow: `inset 0 0 0 4px #fff, inset 0 0 0 5px ${primaryColor}` }}
          aria-hidden="true"
        />
      )}

      {/* COMPACT TOP BAR */}
      {isCompact && (
        <div
          className="h-2 w-full shrink-0 z-20"
          style={{ backgroundColor: primaryColor }}
          aria-hidden="true"
        />
      )}

      {/* MAIN CLINICAL CONTENT AREA */}
      <div
        className={`relative z-10 flex-1 flex flex-col ${
          isCustomLetterhead
            ? ''
            : isClassic
              ? 'pt-9 pb-28 pl-[24.2%] pr-7 sm:pr-8'
              : isModern
                ? 'pt-5 pb-16 px-6 sm:px-8'
                : isExecutive
                  ? 'pt-7 pb-16 px-8 sm:px-10'
                  : 'pt-4 pb-12 px-5 sm:px-6'
        }`}
        style={customPadStyle}
      >
        {/* Inline Header Variants */}
        {isClassic && (
          <header className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 uppercase leading-tight font-display">
                {prescription.doctorName}
              </h1>
              <div className="mt-1 text-[11px] text-slate-600 leading-snug">
                <div>{doctorSubtitle}</div>
                {regLine && <div>{regLine}</div>}
              </div>
            </div>
            <div className="text-right shrink-0 max-w-[44%]">
              <div
                className="text-sm sm:text-base font-extrabold leading-tight"
                style={{ color: primaryColor }}
              >
                {clinicName}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">{clinicTagline}</div>
              <div className="text-[10px] font-mono text-slate-500 mt-1">
                {prescription.rxNumber} · {prescription.patientUhid}
              </div>
            </div>
          </header>
        )}

        {isExecutive && (
          <header
            className="pb-3 mb-2 border-b"
            style={{ borderBottomColor: primaryColor }}
          >
            <div className="flex items-center justify-center gap-3 pb-2 border-b border-slate-200 text-center">
              {logoUrl && (
                <img src={logoUrl} alt="Clinic logo" className="w-9 h-9 object-contain shrink-0" />
              )}
              <div>
                <div
                  className="font-serif text-base font-bold uppercase tracking-wider"
                  style={{ color: primaryColor }}
                >
                  {clinicName}
                </div>
                <div className="text-[10px] text-slate-500">{clinicTagline}</div>
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">{prescription.doctorName}</div>
                <div className="text-[11px] text-slate-600">
                  {doctorSubtitle}
                  {regLine ? ` | ${regLine}` : ''}
                </div>
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                {prescription.rxNumber} · {prescription.patientUhid}
              </div>
            </div>
          </header>
        )}

        {isCompact && (
          <header className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-slate-200">
            <div className="flex items-center gap-2.5 min-w-0">
              {logoUrl && (
                <img src={logoUrl} alt="Clinic logo" className="w-8 h-8 object-contain shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate" style={{ color: primaryColor }}>
                  {clinicName}
                </div>
                <div className="text-[10px] text-slate-600 truncate">
                  {prescription.doctorName} · {doctorSubtitle}
                  {regLine ? ` · ${regLine}` : ''}
                </div>
              </div>
            </div>
            <div className="text-[10px] font-mono text-slate-500 shrink-0">
              {prescription.rxNumber}
            </div>
          </header>
        )}

        {isCustomLetterhead && logoUrl && !bgUrl && (
          <div className="flex justify-end mb-2">
            <img src={logoUrl} alt="Clinic logo" className="h-10 object-contain" />
          </div>
        )}

        {/* Underlined Patient Details Bar: Name / Age / Sex / Date */}
        <div
          className={`${isClassic ? 'mt-6' : 'mt-2'} flex flex-wrap sm:flex-nowrap items-baseline gap-x-2.5 gap-y-1.5 text-[11px] text-slate-700`}
        >
          <div className="flex items-baseline gap-1 flex-1 min-w-[140px]">
            <span className="shrink-0">Name:</span>
            <span className="flex-1 border-b border-slate-500 pb-0.5 px-1 font-semibold text-slate-900 truncate">
              {prescription.patientName}
            </span>
          </div>
          <div className="flex items-baseline gap-1 w-16 shrink-0">
            <span>Age:</span>
            <span className="flex-1 border-b border-slate-500 pb-0.5 px-0.5 font-semibold text-slate-900 text-center">
              {patient ? `${patient.age}y` : ''}
            </span>
          </div>
          <div className="flex items-baseline gap-1 w-20 shrink-0">
            <span>Sex:</span>
            <span className="flex-1 border-b border-slate-500 pb-0.5 px-0.5 font-semibold text-slate-900 text-center">
              {patient ? patient.gender : ''}
            </span>
          </div>
          <div className="flex items-baseline gap-1 w-28 shrink-0">
            <span>Date:</span>
            <span className="flex-1 border-b border-slate-500 pb-0.5 px-0.5 font-semibold text-slate-900 font-mono text-[10px]">
              {prescription.visitDate}
            </span>
          </div>
        </div>

        {/* Classic Serif Rx Symbol */}
        <div className="mt-4 flex items-baseline justify-between">
          <div className="font-serif text-3xl font-bold leading-none" style={{ color: accentColor }}>
            Rx
          </div>
          {isCustomLetterhead && (
            <div className="text-[10px] font-mono text-slate-500">
              {prescription.rxNumber} · {prescription.patientUhid}
            </div>
          )}
        </div>

        {/* Draft Warning Banner */}
        {isDraft && (
          <div className="mt-2.5 px-3 py-1 bg-amber-50 border border-amber-400 rounded text-[10px] font-bold text-amber-900 text-center uppercase tracking-wider">
            Draft Prescription — Not Yet Finalized
          </div>
        )}

        {/* Chief Complaint & Diagnosis */}
        {tpl.showComplaintDiagnosis && (prescription.chiefComplaint || prescription.diagnosis) && (
          <div className="mt-2.5 pb-2 border-b border-slate-200 text-[11px] space-y-0.5">
            {prescription.chiefComplaint && (
              <div>
                <span className="font-semibold text-slate-600">Chief Complaint: </span>
                <span className="text-slate-900">{prescription.chiefComplaint}</span>
              </div>
            )}
            {prescription.diagnosis && (
              <div>
                <span className="font-semibold text-slate-600">Diagnosis: </span>
                <span className="font-semibold text-slate-900">{prescription.diagnosis}</span>
              </div>
            )}
          </div>
        )}

        {/* Medications Table */}
        {prescription.medicines.length > 0 && (
          <div className="mt-3">
            <div
              className="text-[10px] font-bold uppercase tracking-wider mb-1"
              style={{ color: primaryColor }}
            >
              Prescribed Medications
            </div>
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50/90 border-y border-slate-300 text-slate-700 text-[10px]">
                  <th className="py-1 px-1.5 w-6 text-center font-semibold">#</th>
                  <th className="py-1 px-1.5 font-semibold">Medicine</th>
                  <th className="py-1 px-1.5 font-semibold">Dosage</th>
                  <th className="py-1 px-1.5 font-semibold">Frequency</th>
                  <th className="py-1 px-1.5 font-semibold">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {prescription.medicines.map((med, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-1.5 text-center text-slate-500 align-top">{idx + 1}</td>
                    <td className="py-1.5 px-1.5 align-top">
                      <div className="font-semibold text-slate-900">{med.name}</div>
                      {med.instructions && (
                        <div className="text-[10px] text-slate-500 italic">{med.instructions}</div>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5 text-slate-800 align-top">{med.dosage || '—'}</td>
                    <td className="py-1.5 px-1.5 text-slate-800 align-top">{med.frequency || '—'}</td>
                    <td className="py-1.5 px-1.5 text-slate-800 align-top">{med.duration || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Investigations & Procedures */}
        {hasInvestigations && (
          <div className="mt-3 text-[11px] space-y-0.5">
            <div
              className="text-[10px] font-bold uppercase tracking-wider"
              style={{ color: primaryColor }}
            >
              Investigations &amp; Procedures
            </div>
            {prescription.labTests.length > 0 && (
              <div>
                <strong className="text-slate-700">Laboratory Tests: </strong>
                <span className="text-slate-900">{prescription.labTests.join(' • ')}</span>
              </div>
            )}
            {prescription.imagingTests.length > 0 && (
              <div>
                <strong className="text-slate-700">Imaging: </strong>
                <span className="text-slate-900">{prescription.imagingTests.join(' • ')}</span>
              </div>
            )}
            {prescription.procedures.length > 0 && (
              <div>
                <strong className="text-slate-700">Procedures: </strong>
                <span className="text-slate-900">{prescription.procedures.join(' • ')}</span>
              </div>
            )}
          </div>
        )}

        {/* Specialist / Department Referral */}
        {(prescription.referralDepartment?.trim() ||
          prescription.referralDoctor?.trim() ||
          prescription.referralNotes?.trim()) && (
          <div className="mt-3 text-[11px] space-y-0.5">
            <div
              className="text-[10px] font-bold uppercase tracking-wider"
              style={{ color: primaryColor }}
            >
              Referral
            </div>
            {prescription.referralDepartment?.trim() && (
              <div>
                <strong className="text-slate-700">Referred Department: </strong>
                <span className="text-slate-900">{prescription.referralDepartment}</span>
              </div>
            )}
            {prescription.referralDoctor?.trim() && (
              <div>
                <strong className="text-slate-700">Referred Doctor: </strong>
                <span className="text-slate-900">{prescription.referralDoctor}</span>
              </div>
            )}
            {prescription.referralNotes?.trim() && (
              <div>
                <strong className="text-slate-700">Referral Notes: </strong>
                <span className="text-slate-900">{prescription.referralNotes}</span>
              </div>
            )}
          </div>
        )}

        {/* Advice & Follow-up */}
        {prescription.clinicalNotes && (
          <div className="mt-3 text-[11px]">
            <div
              className="text-[10px] font-bold uppercase tracking-wider mb-0.5"
              style={{ color: primaryColor }}
            >
              Clinical Advice &amp; Notes
            </div>
            <p className="text-slate-800 whitespace-pre-wrap">{prescription.clinicalNotes}</p>
          </div>
        )}

        {tpl.showFollowUp && prescription.followUpDate && (
          <div className="mt-2.5 text-[11px] font-semibold text-slate-900">
            Next Follow-up Visit: <span className="font-mono">{prescription.followUpDate}</span>
          </div>
        )}

        {/* Signature Line */}
        {tpl.showSignature && (
          <div className="mt-auto pt-5 flex justify-end">
            <div className="w-44 text-right">
              <div className="border-t border-slate-500 pt-1 text-[11px] font-bold text-slate-900">
                {prescription.doctorName}
              </div>
              <div className="text-[10px] text-slate-500">{doctorSubtitle}</div>
            </div>
          </div>
        )}
      </div>

      {/* FOOTERS */}
      {!isCustomLetterhead && tpl.showFooterBand && isClassic && (
        <>
          <div
            className="absolute left-0 right-0 bottom-9 h-13 z-20 flex items-center pl-[18%] pr-5 text-white"
            style={{ backgroundColor: primaryColor }}
          >
            <div className="absolute left-[9.2%] w-[5.7%] flex items-center justify-center">
              <svg className="w-5 h-6" viewBox="0 0 24 28" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <path
                  d="M12 1C6.5 1 2 5.4 2 10.9c0 7.2 10 16.1 10 16.1s10-8.9 10-16.1C22 5.4 17.5 1 12 1z"
                  fill="#ffffff"
                />
                <path
                  d="M10.7 6.5h2.6v3.2h3.2v2.6h-3.2v3.2h-2.6v-3.2H7.5V9.7h3.2V6.5z"
                  fill={primaryColor}
                />
              </svg>
            </div>
            <div className="text-[10px] leading-snug min-w-0">
              <div className="truncate">
                <strong>{footerPrimaryLabel}: </strong>
                {clinicSettings.address || clinicName}
              </div>
              <div className="truncate">
                <strong>{footerSecondaryLabel}: </strong>
                {[clinicName, clinicSettings.email].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className="absolute left-0 right-0 bottom-0 h-9 z-10 flex items-center justify-center pl-[14%] text-[11px] text-slate-900 bg-white/90">
            {appointmentCallout}
          </div>
        </>
      )}

      {!isCustomLetterhead && tpl.showFooterBand && !isClassic && (
        <div
          className={`relative z-20 px-6 py-2.5 text-[10px] ${
            isModern ? 'text-white' : 'text-slate-600 border-t bg-white/95 text-center'
          }`}
          style={
            isModern
              ? { backgroundColor: accentColor }
              : { borderTopColor: primaryColor }
          }
        >
          <div className="truncate">
            <strong>{footerPrimaryLabel}: </strong>
            {clinicSettings.address || clinicName}
          </div>
          <div className="truncate opacity-90">{appointmentCallout}</div>
        </div>
      )}
    </div>
  );
}

export function PrescriptionPrintModal({
  prescription,
  patient: initialPatient,
  initialShowShare = false,
  onClose,
}: PrescriptionPrintModalProps) {
  const { user, effectiveRole, staffProfile, allDoctors, clinicSettings } = useAuth();
  const [resolvedPatient, setResolvedPatient] = useState<PatientRecord | null>(
    initialPatient || null,
  );
  const [doctorLicense, setDoctorLicense] = useState<string>('');
  const [template, setTemplate] = useState<DocumentTemplateConfig>(() =>
    getDefaultDocumentTemplate('prescription'),
  );
  const [assets, setAssets] = useState<TemplateAssetBundle>({
    backgroundDataUrl: null,
    logoDataUrl: null,
  });

  // Share Panel state
  const [showSharePanel, setShowSharePanel] = useState(initialShowShare);
  const [recipientPhone, setRecipientPhone] = useState(initialPatient?.mobile || '');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    setShowSharePanel(initialShowShare);
    setShareFeedback(null);
    setCopiedMsg(false);
  }, [prescription?.id, initialShowShare]);

  // Load saved prescription format & local uploaded letterhead/logo assets
  useEffect(() => {
    if (!prescription || effectiveRole === 'receptionist') return;
    let cancelled = false;
    void Promise.all([
      fetchDocumentTemplate('prescription'),
      loadTemplateAssetBundle('prescription'),
    ]).then(([tpl, bundle]) => {
      if (!cancelled) {
        setTemplate(tpl);
        setAssets(bundle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [prescription, effectiveRole]);

  // Fetch patient demographics (age/gender/mobile) if not already supplied
  useEffect(() => {
    if (!prescription || effectiveRole === 'receptionist') return;
    if (initialPatient && initialPatient.id === prescription.patientId) {
      setResolvedPatient(initialPatient);
      return;
    }
    let cancelled = false;
    setResolvedPatient(null);
    void getDoc(doc(db, 'patients', prescription.patientId))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          setResolvedPatient({ id: snap.id, ...snap.data() } as PatientRecord);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [prescription, initialPatient, effectiveRole]);

  // Populate share defaults when prescription or patient resolves
  useEffect(() => {
    if (!prescription) return;
    setRecipientPhone((prev) => prev || resolvedPatient?.mobile || '');
    setShareMessage(buildPrescriptionShareText(prescription, clinicSettings, resolvedPatient));
  }, [prescription, resolvedPatient, clinicSettings]);

  // Fetch doctor's registration / license number if permitted (Admin or owning Doctor)
  useEffect(() => {
    if (!prescription || effectiveRole === 'receptionist') return;
    let cancelled = false;
    setDoctorLicense('');
    if (effectiveRole === 'admin' || user.uid === prescription.doctorId) {
      void getDoc(doc(db, 'staffPrivate', prescription.doctorId))
        .then((snap) => {
          if (!cancelled && snap.exists()) {
            setDoctorLicense(String(snap.data()?.licenseNumber || ''));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [prescription, effectiveRole, user.uid]);

  if (!prescription || effectiveRole === 'receptionist') return null;

  const doctorMeta = allDoctors.find((d) => d.uid === prescription.doctorId);

  const docData: PrescriptionDocumentData = {
    prescription,
    patient: resolvedPatient,
    clinicSettings,
    doctorDepartment: doctorMeta?.department,
    doctorSpecialization: doctorMeta?.specialization,
    doctorLicenseNumber: doctorLicense,
    template,
    assets,
  };

  const logOutputAudit = (
    action: 'PRESCRIPTION_PRINTED' | 'PRESCRIPTION_PDF_EXPORTED' | 'PRESCRIPTION_SHARED',
    detail?: string,
  ) => {
    void recordAuditLog({
      actorId: user.uid,
      actorName: staffProfile?.displayName || user.displayName || 'Clinician',
      actorRole: effectiveRole,
      action,
      resourceType: 'prescriptions',
      resourceId: prescription.id,
      summary:
        detail ||
        `${action === 'PRESCRIPTION_PRINTED' ? 'Printed' : action === 'PRESCRIPTION_SHARED' ? 'Shared' : 'Downloaded PDF for'} ${prescription.rxNumber} (${prescription.patientUhid})`,
    }).catch(() => {});
  };

  const handlePrint = () => {
    printPrescriptionOnly(docData);
    logOutputAudit('PRESCRIPTION_PRINTED');
  };

  const handleDownloadPdf = () => {
    downloadPrescriptionPdf(docData);
    logOutputAudit('PRESCRIPTION_PDF_EXPORTED');
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopiedMsg(true);
      setShareFeedback('Formatted prescription copied to clipboard.');
      logOutputAudit('PRESCRIPTION_SHARED', `Copied prescription ${prescription.rxNumber} text`);
      window.setTimeout(() => setCopiedMsg(false), 2500);
    } catch {
      setShareFeedback('Select and copy the message text above manually.');
    }
  };

  const handleNativeSharePdf = async () => {
    try {
      const { blob, filename } = createPrescriptionPdfBlob(docData);
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [pdfFile] }))) {
        await nav.share({
          title: `Prescription ${prescription.rxNumber}`,
          text: shareMessage,
          files: [pdfFile],
        });
        setShareFeedback('Prescription PDF shared.');
        logOutputAudit('PRESCRIPTION_SHARED', `Shared ${prescription.rxNumber} PDF via device share sheet`);
        return;
      }
      // Graceful fallback: download PDF + copy text so user can attach immediately
      downloadPrescriptionPdf(docData);
      try {
        await navigator.clipboard.writeText(shareMessage);
      } catch {
        // Ignore clipboard denial
      }
      setShareFeedback(
        'PDF downloaded and prescription text copied — attach the PDF in WhatsApp or Email.',
      );
      logOutputAudit('PRESCRIPTION_PDF_EXPORTED');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      downloadPrescriptionPdf(docData);
      setShareFeedback('PDF downloaded for sharing.');
    }
  };

  const emailSubject = `Prescription ${prescription.rxNumber} — ${prescription.patientName} (${clinicSettings.clinicName || 'Clinic'})`;
  const waUrl = buildWhatsAppUrl(recipientPhone, shareMessage);
  const smsUrl = buildSmsUrl(recipientPhone, shareMessage);
  const mailtoUrl = buildMailtoUrl(recipientEmail, emailSubject, shareMessage);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-100 border border-slate-200 rounded-xl w-full max-w-3xl my-6 flex flex-col max-h-[92vh] overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Prescription Preview — {prescription.rxNumber}
            </h2>
            <p className="text-xs text-slate-500">
              Using active {template.paperSize} format ({template.preset.replace('-', ' ')}). Print, download PDF, or send directly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSharePanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap transition-colors ${
                showSharePanel
                  ? 'bg-teal-50 text-teal-800 border-teal-300'
                  : 'text-slate-800 bg-white border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Send className="w-4 h-4 text-teal-700" />
              Send / Share
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-slate-600" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print Prescription
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              aria-label="Close prescription preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {showSharePanel && (
          <div className="px-5 py-4 bg-white border-b border-slate-200 space-y-3 shrink-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient Phone (WhatsApp / SMS)
                </label>
                <input
                  type="tel"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient Email (Optional)
                </label>
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="patient@example.com"
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prescription Message Preview (Editable)
              </label>
              <textarea
                rows={4}
                value={shareMessage}
                onChange={(e) => setShareMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg text-slate-800 bg-slate-50"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setShareFeedback('Opened WhatsApp with formatted prescription.');
                  logOutputAudit(
                    'PRESCRIPTION_SHARED',
                    `Sent ${prescription.rxNumber} via WhatsApp`,
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Send via WhatsApp
              </a>

              <a
                href={smsUrl}
                onClick={() => {
                  setShareFeedback('Opened SMS composer with formatted prescription.');
                  logOutputAudit('PRESCRIPTION_SHARED', `Sent ${prescription.rxNumber} via SMS`);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Send via SMS
              </a>

              <a
                href={mailtoUrl}
                onClick={() => {
                  setShareFeedback('Opened Email composer with formatted prescription.');
                  logOutputAudit('PRESCRIPTION_SHARED', `Sent ${prescription.rxNumber} via Email`);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                Send via Email
              </a>

              <button
                type="button"
                onClick={() => void handleNativeSharePdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5 text-teal-700" />
                Share PDF File
              </button>

              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap"
              >
                {copiedMsg ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                )}
                {copiedMsg ? 'Copied!' : 'Copy Text'}
              </button>
            </div>

            {shareFeedback && (
              <p className="text-xs text-teal-700 font-medium">{shareFeedback}</p>
            )}
          </div>
        )}

        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          <div className="max-w-[680px] mx-auto">
            <PrescriptionPreviewSheet data={docData} />
          </div>
        </div>
      </div>
    </div>
  );
}
