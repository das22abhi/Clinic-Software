import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FlaskConical, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../AuthGate';
import { collectLabSample, transitionLabSample } from '../../lib/labService';
import { SampleBarcodePreview } from './SampleBarcodePreview';
import type {
  InvestigationOrderRecord,
  LabSampleRecord,
  MasterLabTestRecord,
} from '../../types/clinic';

interface LabSampleManagerModalProps {
  open: boolean;
  order: InvestigationOrderRecord | null;
  existingSamples: LabSampleRecord[];
  masterLabTests: MasterLabTestRecord[];
  onClose: () => void;
  onUpdated: (sample?: LabSampleRecord) => void;
}

export function LabSampleManagerModal({
  open,
  order,
  existingSamples,
  masterLabTests,
  onClose,
  onUpdated,
}: LabSampleManagerModalProps) {
  const { user, effectiveRole, staffProfile } = useAuth();
  const [sampleType, setSampleType] = useState('Serum (SST)');
  const [collectionInstructions, setCollectionInstructions] = useState('');
  const [collectionNote, setCollectionNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeSample = useMemo(
    () =>
      existingSamples.find(
        (s) => s.status !== 'rejected' && s.status !== 'recollection_requested',
      ) || null,
    [existingSamples],
  );

  const latestRejectedSample = useMemo(
    () =>
      existingSamples.find(
        (s) => s.status === 'rejected' || s.status === 'recollection_requested',
      ) || null,
    [existingSamples],
  );

  useEffect(() => {
    if (!open || !order) return;
    setError(null);
    setRejectionReason('');
    setActionNote('');
    setCollectionNote('');

    const labItems = order.items.filter((i) => i.investigationType === 'lab');
    const types = new Set<string>();
    const instructions: string[] = [];

    for (const item of labItems) {
      if (item.sampleOrBodyPart && item.sampleOrBodyPart !== 'General') {
        types.add(item.sampleOrBodyPart);
      }
      const matched = masterLabTests.find(
        (t) =>
          (item.masterTestId && t.id === item.masterTestId) ||
          t.code.toUpperCase() === item.code.toUpperCase(),
      );
      if (matched?.sampleType) types.add(matched.sampleType);
      if (matched?.collectionInstructions) instructions.push(`${matched.name}: ${matched.collectionInstructions}`);
    }

    setSampleType(types.size > 0 ? Array.from(types).join(' + ') : 'EDTA / Serum');
    setCollectionInstructions(instructions.join(' | ').slice(0, 240));
  }, [open, order, masterLabTests]);

  if (!open || !order) return null;

  const actor = {
    uid: user.uid,
    name: staffProfile?.displayName || user.displayName || 'Lab Technician',
    role: effectiveRole,
  };

  const handleCollectSample = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await collectLabSample(actor, order, {
        sampleType,
        collectionInstructions,
        note: collectionNote,
        parentSampleId: latestRejectedSample?.id,
      });
      onUpdated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record sample collection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSampleTransition = async (
    sample: LabSampleRecord,
    nextStatus: 'received' | 'accepted' | 'rejected' | 'recollection_requested',
  ) => {
    setSubmitting(true);
    setError(null);
    try {
      const reason =
        nextStatus === 'rejected' || nextStatus === 'recollection_requested'
          ? rejectionReason.trim()
          : actionNote.trim();
      await transitionLabSample(actor, sample, order, nextStatus, reason);
      onUpdated(sample);
      if (nextStatus === 'rejected' || nextStatus === 'recollection_requested') {
        setRejectionReason('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update sample status.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-teal-700">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{order.orderNumber}</span>
              <span>·</span>
              <span>{order.patientUhid}</span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">
              Specimen Collection &amp; Custody — {order.patientName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close sample modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Active Sample View & Actions */}
          {activeSample ? (
            <div className="space-y-4">
              <SampleBarcodePreview sample={activeSample} />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border border-slate-200 rounded-lg p-3.5 bg-white">
                <div>
                  <div className="text-slate-400">Status</div>
                  <div className="font-semibold text-slate-900 capitalize mt-0.5">
                    {activeSample.status.replace(/_/g, ' ')}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Collected By</div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {activeSample.collectedByName || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Collection Time</div>
                  <div className="font-mono text-slate-700 mt-0.5 tabular-nums">
                    {activeSample.collectedAt
                      ? activeSample.collectedAt.slice(0, 16).replace('T', ' ')
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Received At Lab</div>
                  <div className="font-mono text-slate-700 mt-0.5 tabular-nums">
                    {activeSample.receivedAt
                      ? activeSample.receivedAt.slice(0, 16).replace('T', ' ')
                      : 'Pending'}
                  </div>
                </div>
              </div>

              {/* Lab Custody Processing Controls */}
              {activeSample.status !== 'completed' && (
                <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/70">
                  <div className="text-xs font-semibold text-slate-800">
                    Specimen Receiving &amp; Quality Check
                  </div>
                  <input
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="Optional accession / receiving note (e.g. Integrity verified, centrifuged)..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {activeSample.status === 'collected' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSampleTransition(activeSample, 'received')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Received in Lab
                      </button>
                    )}
                    {(activeSample.status === 'collected' || activeSample.status === 'received') && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSampleTransition(activeSample, 'accepted')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Accept Specimen for Testing
                      </button>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <div className="text-xs font-medium text-rose-700">
                      Specimen Quality Issue? Reject or Request Recollection
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        placeholder="Mandatory reason (e.g. Hemolyzed sample, insufficient volume, clotted EDTA)..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-rose-200 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleSampleTransition(activeSample, 'recollection_requested')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reject &amp; Request Recollection
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* New / Recollection Sample Registration Form */
            <form onSubmit={handleCollectSample} className="space-y-4">
              {latestRejectedSample && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                  <strong>Recollection Required:</strong> Previous sample{' '}
                  <span className="font-mono">{latestRejectedSample.sampleCode}</span> was rejected (
                  {latestRejectedSample.rejectionReason || 'Quality failure'}). Generating a new specimen ID will link the replacement chain automatically.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Specimen / Tube Type
                  </label>
                  <input
                    type="text"
                    required
                    value={sampleType}
                    onChange={(e) => setSampleType(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Collection Staff
                  </label>
                  <input
                    type="text"
                    disabled
                    value={actor.name}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Collection &amp; Handling Instructions
                </label>
                <input
                  type="text"
                  value={collectionInstructions}
                  onChange={(e) => setCollectionInstructions(e.target.value)}
                  placeholder="e.g. Fasting specimen, invert gently 8 times, protect from light"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phlebotomy Notes (Optional)
                </label>
                <input
                  type="text"
                  value={collectionNote}
                  onChange={(e) => setCollectionNote(e.target.value)}
                  placeholder="e.g. Left antecubital vein, fasting confirmed"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60"
                >
                  {submitting
                    ? 'Generating Barcode & QR...'
                    : latestRejectedSample
                      ? 'Collect Replacement Specimen'
                      : 'Generate Sample ID & Collect'}
                </button>
              </div>
            </form>
          )}

          {/* Sample Custody History */}
          {existingSamples.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">Specimen Tracking History</div>
              {existingSamples.map((smp) => (
                <div key={smp.id} className="border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{smp.sampleCode}</span>
                    <span className="capitalize font-medium text-slate-600">
                      {smp.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {(smp.history || []).map((h, idx) => (
                      <div key={idx} className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span className="font-mono text-slate-400">
                          {h.changedAt.slice(0, 16).replace('T', ' ')}
                        </span>
                        <span className="font-medium text-slate-800 capitalize">
                          {h.status.replace(/_/g, ' ')}
                        </span>
                        <span>by {h.changedByName}</span>
                        {h.note && <span className="text-slate-500">— {h.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
