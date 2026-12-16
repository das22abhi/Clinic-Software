import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  LAB_FLAG_META,
  returnLabReportToTechnician,
  verifyAndPublishLabReport,
} from '../../lib/labService';
import { downloadLabReportPdf } from '../../lib/labReportPdf';
import { canPerformAction } from '../../lib/rbac';
import type {
  InvestigationOrderRecord,
  LabReportRecord,
  LabSampleRecord,
} from '../../types/clinic';

interface LabVerificationModalProps {
  open: boolean;
  report: LabReportRecord | null;
  order?: InvestigationOrderRecord | null;
  sample?: LabSampleRecord | null;
  onClose: () => void;
  onVerified: (updated: LabReportRecord) => void;
  onReturned: () => void;
}

export function LabVerificationModal({
  open,
  report,
  order,
  sample,
  onClose,
  onVerified,
  onReturned,
}: LabVerificationModalProps) {
  const {
    user,
    effectiveRole,
    staffProfile,
    customRoles,
    organizations,
    clinicSettings,
  } = useAuth();

  const [pathologistName, setPathologistName] = useState('');
  const [qualification, setQualification] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [signature, setSignature] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canVerify = canPerformAction(
    effectiveRole,
    'laboratory',
    'verify',
    customRoles,
    staffProfile?.customRoleIds,
  );

  useEffect(() => {
    if (!open || !report) return;
    setError(null);
    const defaultName =
      report.pathologistName || staffProfile?.displayName || user.displayName || '';
    setPathologistName(defaultName);
    setQualification(report.pathologistQualification || staffProfile?.qualification || 'MD Pathology');
    setRegNumber(report.pathologistRegNumber || staffProfile?.registrationNumber || '');
    setSignature(
      report.pathologistSignature || (defaultName ? `Dr. ${defaultName.replace(/^Dr\.?\s*/i, '')}` : ''),
    );
    setRemarks(report.pathologistRemarks || '');
  }, [open, report, staffProfile, user.displayName]);

  if (!open || !report) return null;

  const isPublished = report.status === 'published' || report.status === 'verified';
  const organization = organizations.find((o) => o.id === report.organizationId) || null;

  const actor = {
    uid: user.uid,
    name: staffProfile?.displayName || user.displayName || 'Pathologist',
    role: effectiveRole,
    qualification,
    registrationNumber: regNumber,
  };

  const handleVerifyAndPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canVerify) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await verifyAndPublishLabReport(
        actor,
        report,
        order || undefined,
        sample || undefined,
        {
          pathologistName,
          pathologistQualification: qualification,
          pathologistRegNumber: regNumber,
          pathologistSignature: signature,
          pathologistRemarks: remarks,
        },
      );
      onVerified(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify and publish report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturn = async () => {
    if (!canVerify) return;
    setSubmitting(true);
    setError(null);
    try {
      await returnLabReportToTechnician(actor, report, order || undefined, remarks);
      onReturned();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to return report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async (targetReport: LabReportRecord = report) => {
    setDownloadingPdf(true);
    try {
      await downloadLabReportPdf({
        report: targetReport,
        sample: sample || null,
        organization,
        clinicSettings,
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-teal-700">
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>{report.reportNumber}</span>
              <span>·</span>
              <span>{report.orderNumber}</span>
              {report.sampleCode && (
                <>
                  <span>·</span>
                  <span>Sample {report.sampleCode}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">
              {isPublished ? 'Verified Laboratory Report' : 'Pathologist Report Verification'} —{' '}
              {report.patientName} ({report.patientAge}y {report.patientGender} · {report.patientUhid})
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              {downloadingPdf ? 'Generating...' : 'Download A4 PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              aria-label="Close verification modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {report.hasCriticalValues && (
            <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">CRITICAL RESULT THRESHOLD EXCEEDED</div>
                <div className="mt-0.5">
                  Review critical parameters below carefully before verifying and notifying referring clinician{' '}
                  <strong>{report.referringDoctorName}</strong>.
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Report Metadata */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
            <div>
              <div className="text-slate-400">Referring Clinician</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {report.referringDoctorName || '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Performed By</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {report.technicianName || 'Lab Technician'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Category</div>
              <div className="font-medium text-slate-900 mt-0.5">{report.testCategory}</div>
            </div>
            <div>
              <div className="text-slate-400">Approval Status</div>
              <div className="font-semibold text-teal-800 capitalize mt-0.5">
                {report.status.replace(/_/g, ' ')}
              </div>
            </div>
          </div>

          {/* Results Table */}
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">Test / Parameter</th>
                  <th className="py-2.5 px-3 font-medium text-right">Observed</th>
                  <th className="py-2.5 px-3 font-medium">Unit</th>
                  <th className="py-2.5 px-3 font-medium">Reference Range</th>
                  <th className="py-2.5 px-3 font-medium">Status Flag</th>
                  <th className="py-2.5 px-3 font-medium">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.results.map((row) => {
                  const flagMeta = LAB_FLAG_META[row.flag] || LAB_FLAG_META.normal;
                  return (
                    <tr
                      key={row.rowId}
                      className={
                        flagMeta.isCritical
                          ? 'bg-rose-50/40'
                          : flagMeta.isAbnormal
                            ? 'bg-amber-50/30'
                            : ''
                      }
                    >
                      <td className="py-2.5 px-3">
                        <div className="text-[11px] text-slate-400">{row.testName}</div>
                        <div className="font-medium text-slate-900">{row.parameterName}</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          flagMeta.isCritical
                            ? 'text-rose-700'
                            : flagMeta.isAbnormal
                              ? 'text-amber-800'
                              : 'text-slate-900'
                        }`}
                      >
                        {row.observedValue || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{row.unit || '—'}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                        {row.refRangeDisplay}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap ${flagMeta.className}`}
                        >
                          {flagMeta.shortLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{row.remarks || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {report.technicianRemarks && (
            <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-slate-700">
              <strong>Technician QC Note:</strong> {report.technicianRemarks}
            </div>
          )}

          {/* Pathologist Sign-off / Published Block */}
          {isPublished ? (
            <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>Digitally Verified &amp; Published</span>
                </div>
                <div className="text-slate-700">
                  Signed by <strong>{report.pathologistName}</strong>
                  {report.pathologistQualification ? ` (${report.pathologistQualification})` : ''}
                  {report.pathologistRegNumber ? ` · Reg. No. ${report.pathologistRegNumber}` : ''}
                </div>
                {report.pathologistRemarks && (
                  <div className="text-slate-600">Remarks: {report.pathologistRemarks}</div>
                )}
              </div>
              <div className="text-right">
                <div className="font-serif italic text-base text-teal-800">
                  {report.pathologistSignature}
                </div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {report.verifiedAt.slice(0, 16).replace('T', ' ')}
                </div>
              </div>
            </div>
          ) : !canVerify ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                Only an authorized <strong>Pathologist</strong> or Platform Administrator can verify, digitally sign, and publish final laboratory reports.
              </span>
            </div>
          ) : (
            <form onSubmit={handleVerifyAndPublish} className="border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                <span>Pathologist Verification &amp; Digital Signature</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pathologist Name
                  </label>
                  <input
                    type="text"
                    required
                    value={pathologistName}
                    onChange={(e) => setPathologistName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qualification
                  </label>
                  <input
                    type="text"
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    placeholder="e.g. MD Pathology, DCP"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Medical Registration No.
                  </label>
                  <input
                    type="text"
                    value={regNumber}
                    onChange={(e) => setRegNumber(e.target.value)}
                    placeholder="e.g. MCI-45821"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Digital Signature Stamp
                  </label>
                  <input
                    type="text"
                    required
                    value={signature}
                    onChange={(e) => setSignature(e.target.value)}
                    placeholder="Type full name for digital signature"
                    className="w-full px-3 py-2 text-sm font-serif italic bg-slate-50 border border-slate-200 rounded-lg text-teal-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pathologist Clinical Remarks / Return Reason
                  </label>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Interpretive note or reason if returning to tech..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleReturn()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return to Technician
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {submitting ? 'Verifying...' : 'Verify, Sign & Publish Final Report'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
