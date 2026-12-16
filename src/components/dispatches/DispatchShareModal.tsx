import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Mail,
  MessageSquare,
  Printer,
  Search,
  Smartphone,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  fetchDocumentTemplate,
  fetchPrescriptionById,
  fetchPrescriptionDispatches,
  sharePrescriptionDispatch,
} from '../../lib/clinicService';
import { downloadPrescriptionPdf } from '../../lib/prescriptionPdf';
import {
  buildDispatchNoticeText,
  buildMailtoUrl,
  buildPrescriptionShareText,
  buildSmsUrl,
  buildWhatsAppUrl,
} from '../../lib/prescriptionShare';
import { loadTemplateAssetBundle } from '../../lib/templateAssets';
import {
  maskMobileNumber,
  type CommunicationChannel,
  type DispatchStatus,
  type PrescriptionDispatchRecord,
  type PrescriptionRecord,
} from '../../types/clinic';

interface DispatchShareModalProps {
  dispatch: PrescriptionDispatchRecord | null;
  onClose: () => void;
  onShared: () => void;
}

export function DispatchShareModal({ dispatch, onClose, onShared }: DispatchShareModalProps) {
  const { user, effectiveRole, staffProfile, allDoctors, clinicSettings } = useAuth();
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [messageText, setMessageText] = useState('');
  const [linkedRx, setLinkedRx] = useState<PrescriptionRecord | null>(null);
  const [loadingRx, setLoadingRx] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dispatch) return;
    setRecipientPhone(dispatch.patientMobile || '');
    setRecipientEmail('');
    setError(null);
    setStatusNotice(null);
    setCopied(false);
    setLinkedRx(null);

    // Strictly RBAC-safe: Admin & Doctor load the full clinical prescription;
    // Receptionist gets a privacy-safe operational readiness notice (zero clinical details).
    if (effectiveRole === 'admin' || effectiveRole === 'doctor') {
      let cancelled = false;
      setLoadingRx(true);
      void fetchPrescriptionById(effectiveRole, dispatch.prescriptionId)
        .then((rx) => {
          if (cancelled) return;
          setLinkedRx(rx);
          if (rx) {
            setMessageText(buildPrescriptionShareText(rx, clinicSettings, null));
          } else {
            setMessageText(buildDispatchNoticeText(dispatch, clinicSettings));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setMessageText(buildDispatchNoticeText(dispatch, clinicSettings));
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingRx(false);
        });
      return () => {
        cancelled = true;
      };
    } else {
      setMessageText(buildDispatchNoticeText(dispatch, clinicSettings));
    }
  }, [dispatch, effectiveRole, clinicSettings]);

  if (!dispatch) return null;

  const recordDispatch = async (
    channel: Exclude<CommunicationChannel, 'none'>,
    newStatus: DispatchStatus = 'shared',
    closeAfter = false,
  ) => {
    setSubmitting(true);
    setError(null);
    try {
      await sharePrescriptionDispatch(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Staff',
          role: effectiveRole,
        },
        dispatch,
        channel,
        newStatus,
      );
      onShared();
      if (closeAfter) {
        onClose();
      } else {
        setStatusNotice(`Recorded as ${newStatus} via ${channel.toUpperCase()}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update prescription dispatch status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setStatusNotice('Message copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Unable to access clipboard — select and copy the message text above.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!linkedRx || effectiveRole === 'receptionist') return;
    try {
      const [tpl, assets] = await Promise.all([
        fetchDocumentTemplate('prescription'),
        loadTemplateAssetBundle('prescription'),
      ]);
      const doctorMeta = allDoctors.find((d) => d.uid === linkedRx.doctorId);
      downloadPrescriptionPdf({
        prescription: linkedRx,
        patient: null,
        clinicSettings,
        doctorDepartment: doctorMeta?.department,
        doctorSpecialization: doctorMeta?.specialization,
        template: tpl,
        assets,
      });
      await recordDispatch('print', 'shared', false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF.');
    }
  };

  const emailSubject = `Prescription ${dispatch.rxNumber} — ${dispatch.patientName} (${clinicSettings.clinicName || 'Clinic'})`;
  const waUrl = buildWhatsAppUrl(recipientPhone, messageText);
  const smsUrl = buildSmsUrl(recipientPhone, messageText);
  const mailtoUrl = buildMailtoUrl(recipientEmail, emailSubject, messageText);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-6 overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Send &amp; Share Prescription</h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              {dispatch.rxNumber} · {dispatch.patientUhid}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close sharing dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="text-sm text-slate-700 space-y-1 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div className="font-medium text-slate-900">{dispatch.patientName}</div>
            <div className="text-xs text-slate-500">
              Prescribing Physician: {dispatch.doctorName || 'Consultant'} · Visit {dispatch.visitDate}
            </div>
            {effectiveRole === 'receptionist' && (
              <div className="text-[11px] text-slate-500 pt-1">
                Operational pickup/readiness notice only (clinical notes remain private to physicians).
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="disp-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Recipient Phone (WhatsApp / SMS)
              </label>
              <input
                id="disp-phone"
                type="tel"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="e.g. +91 9876543210"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="disp-email" className="block text-xs font-medium text-slate-700 mb-1">
                Recipient Email (Optional)
              </label>
              <input
                id="disp-email"
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="patient@example.com"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="disp-message" className="text-xs font-medium text-slate-700">
                Message Content {loadingRx ? '(Loading prescription...)' : '(Editable)'}
              </label>
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Text'}
              </button>
            </div>
            <textarea
              id="disp-message"
              rows={5}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-2">Send Immediately Via</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void recordDispatch('whatsapp', 'shared', false)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                WhatsApp
              </a>

              <a
                href={smsUrl}
                onClick={() => void recordDispatch('sms', 'shared', false)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                SMS
              </a>

              <a
                href={mailtoUrl}
                onClick={() => void recordDispatch('email', 'shared', false)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
              >
                <Mail className="w-4 h-4 shrink-0" />
                Email
              </a>
            </div>
          </div>

          {statusNotice && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusNotice}</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              {linkedRx && effectiveRole !== 'receptionist' && (
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void recordDispatch('print', 'delivered', true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                Mark Delivered / Handed Over
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DispatchQueueView({
  onShareDispatch,
  refreshKey,
}: {
  onShareDispatch: (dispatch: PrescriptionDispatchRecord) => void;
  refreshKey: number;
}) {
  const { effectiveRole, effectiveDoctorId } = useAuth();
  const [dispatches, setDispatches] = useState<PrescriptionDispatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DispatchStatus>('all');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPrescriptionDispatches(effectiveRole, effectiveDoctorId);
      setDispatches(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load prescription dispatch queue.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole, effectiveDoctorId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, refreshKey]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return dispatches.filter((d) => {
      if (statusFilter !== 'all' && d.dispatchStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        d.rxNumber.toLowerCase().includes(q) ||
        d.patientUhid.toLowerCase().includes(q) ||
        d.patientName.toLowerCase().includes(q) ||
        d.doctorName.toLowerCase().includes(q)
      );
    });
  }, [dispatches, searchTerm, statusFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Authorized Prescription Dispatch Queue
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Track and share finalized prescriptions without exposing restricted clinical details.
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Rx number, UHID, patient, or doctor..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(['all', 'pending', 'ready', 'shared', 'delivered'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No dispatch records match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Rx Number</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Prescribing Doctor</th>
                  <th className="py-2.5 px-4">Status & Channel</th>
                  <th className="py-2.5 px-4">Last Shared</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {d.rxNumber}
                      <div className="text-[11px] text-slate-400">{d.visitDate}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{d.patientName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {d.patientUhid} · {maskMobileNumber(d.patientMobile)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{d.doctorName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 capitalize">
                        {(d.dispatchStatus === 'shared' || d.dispatchStatus === 'delivered') && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        {d.dispatchStatus}
                      </div>
                      <div className="text-[11px] text-slate-500 capitalize">
                        {d.channel === 'none' ? 'Awaiting channel' : `${d.channel} · ${d.sharedCount} sent`}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {d.sharedDate ? (
                        <>
                          <div className="font-mono tabular-nums">{d.sharedDate}</div>
                          <div className="text-[11px] text-slate-400">{d.sharedBy}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onShareDispatch(d)}
                        className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors"
                      >
                        {d.sharedCount > 0 ? 'Resend' : 'Share Now'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
