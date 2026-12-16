import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { canPerformAction } from '../../lib/rbac';
import {
  buildInitialResultRowsForOrder,
  evaluateLabResultFlag,
  LAB_FLAG_META,
  saveLabReportDraftOrSubmit,
} from '../../lib/labService';
import type {
  InvestigationOrderRecord,
  LabReportRecord,
  LabResultRow,
  LabSampleRecord,
  MasterLabTestRecord,
} from '../../types/clinic';

interface LabResultEntryModalProps {
  open: boolean;
  order: InvestigationOrderRecord | null;
  sample?: LabSampleRecord | null;
  existingReport?: LabReportRecord | null;
  masterLabTests: MasterLabTestRecord[];
  onClose: () => void;
  onSaved: (report: LabReportRecord, submitted: boolean) => void;
}

const QUALITATIVE_OPTIONS = [
  'Negative',
  'Positive',
  'Non-Reactive',
  'Reactive',
  'Not Detected',
  'Detected',
  'Normal',
  'Abnormal',
];

export function LabResultEntryModal({
  open,
  order,
  sample,
  existingReport,
  masterLabTests,
  onClose,
  onSaved,
}: LabResultEntryModalProps) {
  const { user, effectiveRole, staffProfile, customRoles } = useAuth();
  const [rows, setRows] = useState<LabResultRow[]>([]);
  const [technicianRemarks, setTechnicianRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !order) return;
    setError(null);
    const initial = buildInitialResultRowsForOrder(order, masterLabTests, existingReport);
    setRows(initial);
    setTechnicianRemarks(existingReport?.technicianRemarks || '');
  }, [open, order, existingReport, masterLabTests]);

  const summary = useMemo(() => {
    const filled = rows.filter((r) => r.observedValue.trim().length > 0).length;
    const critical = rows.filter(
      (r) => r.flag === 'critical_low' || r.flag === 'critical_high',
    ).length;
    const abnormal = rows.filter((r) => r.flag !== 'normal').length;
    return { total: rows.length, filled, critical, abnormal };
  }, [rows]);

  if (!open || !order) return null;

  const canVerify = canPerformAction(
    effectiveRole,
    'laboratory',
    'verify',
    customRoles,
    staffProfile?.customRoleIds,
  );
  const isPendingVerificationForTech =
    existingReport?.status === 'pending_verification' && !canVerify;
  const isLocked =
    existingReport?.status === 'published' ||
    existingReport?.status === 'verified' ||
    isPendingVerificationForTech;

  const handleValueChange = (rowId: string, observedValue: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const flag = evaluateLabResultFlag(observedValue, row);
        return { ...row, observedValue, flag };
      }),
    );
  };

  const handleRemarkChange = (rowId: string, remarks: string) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, remarks } : r)));
  };

  const handleAddCustomParameter = () => {
    const idx = rows.length + 1;
    setRows((prev) => [
      ...prev,
      {
        rowId: `CUSTOM_${Date.now()}_${idx}`,
        testCode: order.items[0]?.code || 'LAB',
        testName: order.items[0]?.name || 'Additional Investigation',
        parameterCode: `P${idx}`,
        parameterName: `Parameter ${idx}`,
        resultType: 'numeric',
        observedValue: '',
        unit: '',
        refRangeDisplay: '—',
        flag: 'normal',
        remarks: '',
      },
    ]);
  };

  const handleUpdateCustomMeta = (
    rowId: string,
    patch: Partial<Pick<LabResultRow, 'parameterName' | 'unit' | 'refRangeDisplay' | 'resultType'>>,
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const updated = { ...row, ...patch };
        updated.flag = evaluateLabResultFlag(updated.observedValue, updated);
        return updated;
      }),
    );
  };

  const handleRemoveRow = (rowId: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const handleSubmit = async (submitForVerification: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await saveLabReportDraftOrSubmit(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Lab Technician',
          role: effectiveRole,
        },
        order,
        sample || undefined,
        existingReport,
        {
          results: rows,
          technicianRemarks,
          submitForVerification,
        },
      );
      onSaved(saved, submitForVerification);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save laboratory results.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-teal-700">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{order.orderNumber}</span>
              {sample && (
                <>
                  <span>·</span>
                  <span>Sample {sample.sampleCode}</span>
                </>
              )}
              {existingReport && (
                <>
                  <span>·</span>
                  <span>{existingReport.reportNumber}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">
              Laboratory Result Entry — {order.patientName} ({order.patientAge}y {order.patientGender} · {order.patientUhid})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close result entry"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {isPendingVerificationForTech && (
            <div className="p-3.5 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Submitted for Pathologist Verification</div>
                <div className="mt-0.5">
                  This report is currently in the Pathologist verification queue and is read-only unless returned for revision.
                </div>
              </div>
            </div>
          )}

          {existingReport?.status === 'rejected' && existingReport.pathologistRemarks && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Returned by Pathologist ({existingReport.pathologistName || 'Reviewer'})
                </div>
                <div className="mt-0.5">{existingReport.pathologistRemarks}</div>
              </div>
            </div>
          )}

          {summary.critical > 0 && (
            <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              <span>
                <strong>Critical Value Alert:</strong> {summary.critical} parameter(s) breached critical safety thresholds. Immediate Pathologist review &amp; clinician notification advised.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Status Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600">
              <span>
                Completed:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {summary.filled}/{summary.total}
                </strong>
              </span>
              <span>
                Abnormal Flags:{' '}
                <strong className="font-mono tabular-nums text-amber-700">{summary.abnormal}</strong>
              </span>
              <span>
                Critical Alerts:{' '}
                <strong className="font-mono tabular-nums text-rose-700">{summary.critical}</strong>
              </span>
            </div>
            {!isLocked && (
              <button
                type="button"
                onClick={handleAddCustomParameter}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Custom Parameter
              </button>
            )}
          </div>

          {/* Dynamic Result Entry Table */}
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">Test &amp; Parameter</th>
                  <th className="py-2.5 px-3 font-medium w-44">Observed Value</th>
                  <th className="py-2.5 px-3 font-medium w-24">Unit</th>
                  <th className="py-2.5 px-3 font-medium w-44">Calibrated Reference</th>
                  <th className="py-2.5 px-3 font-medium w-28">Flag</th>
                  <th className="py-2.5 px-3 font-medium">Remarks</th>
                  {!isLocked && <th className="py-2.5 px-2 w-8" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const flagMeta = LAB_FLAG_META[row.flag];
                  const isCustom = row.rowId.startsWith('CUSTOM_');
                  const options =
                    row.allowedOptions && row.allowedOptions.length > 0
                      ? row.allowedOptions
                      : row.resultType === 'qualitative'
                        ? QUALITATIVE_OPTIONS
                        : null;

                  return (
                    <tr
                      key={row.rowId}
                      className={
                        flagMeta.isCritical
                          ? 'bg-rose-50/40'
                          : flagMeta.isAbnormal
                            ? 'bg-amber-50/30'
                            : 'hover:bg-slate-50/60'
                      }
                    >
                      <td className="py-2.5 px-3 align-top">
                        <div className="text-[11px] text-slate-400">{row.testName}</div>
                        {isCustom && !isLocked ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={row.parameterName}
                              onChange={(e) =>
                                handleUpdateCustomMeta(row.rowId, { parameterName: e.target.value })
                              }
                              onBlur={(e) => {
                                if (!e.target.value.trim()) {
                                  handleUpdateCustomMeta(row.rowId, {
                                    parameterName: row.parameterCode || 'Custom Parameter',
                                  });
                                }
                              }}
                              className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                            />
                            <select
                              value={row.resultType}
                              onChange={(e) =>
                                handleUpdateCustomMeta(row.rowId, {
                                  resultType: e.target.value as LabResultRow['resultType'],
                                })
                              }
                              className="px-1.5 py-1 text-[11px] bg-white border border-slate-200 rounded"
                            >
                              <option value="numeric">Num</option>
                              <option value="qualitative">Qual</option>
                              <option value="text">Text</option>
                            </select>
                          </div>
                        ) : (
                          <div className="font-medium text-slate-900 mt-0.5">
                            {row.parameterName}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        {options ? (
                          <select
                            disabled={isLocked}
                            value={row.observedValue}
                            onChange={(e) => handleValueChange(row.rowId, e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md"
                          >
                            <option value="">Select result...</option>
                            {options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={row.resultType === 'numeric' ? 'number' : 'text'}
                            step="any"
                            disabled={isLocked}
                            value={row.observedValue}
                            onChange={(e) => handleValueChange(row.rowId, e.target.value)}
                            placeholder={row.resultType === 'numeric' ? '0.0' : 'Enter finding...'}
                            className={`w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border rounded-md ${
                              flagMeta.isCritical
                                ? 'border-rose-400 text-rose-900 font-semibold'
                                : flagMeta.isAbnormal
                                  ? 'border-amber-400 text-amber-900 font-semibold'
                                  : 'border-slate-300 text-slate-900'
                            }`}
                          />
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top text-slate-600">
                        {isCustom && !isLocked ? (
                          <input
                            type="text"
                            value={row.unit}
                            onChange={(e) =>
                              handleUpdateCustomMeta(row.rowId, { unit: e.target.value })
                            }
                            placeholder="Unit"
                            className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                          />
                        ) : (
                          row.unit || '—'
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top font-mono tabular-nums text-slate-600">
                        {isCustom && !isLocked ? (
                          <input
                            type="text"
                            value={row.refRangeDisplay}
                            onChange={(e) =>
                              handleUpdateCustomMeta(row.rowId, {
                                refRangeDisplay: e.target.value,
                              })
                            }
                            placeholder="Range"
                            className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                          />
                        ) : (
                          <div>
                            <div>{row.refRangeDisplay}</div>
                            {(row.criticalLow !== undefined || row.criticalHigh !== undefined) && (
                              <div className="text-[10px] text-rose-600 mt-0.5">
                                Critical: {row.criticalLow !== undefined ? `<=${row.criticalLow}` : ''}
                                {row.criticalLow !== undefined && row.criticalHigh !== undefined
                                  ? ' / '
                                  : ''}
                                {row.criticalHigh !== undefined ? `>=${row.criticalHigh}` : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap ${flagMeta.className}`}
                        >
                          {row.observedValue.trim() ? flagMeta.shortLabel : 'PENDING'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={row.remarks}
                          onChange={(e) => handleRemarkChange(row.rowId, e.target.value)}
                          placeholder="Parameter remark..."
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                        />
                      </td>

                      {!isLocked && (
                        <td className="py-2.5 px-2 align-top text-right">
                          {rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.rowId)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded"
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Technician Remarks */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Laboratory Technician Notes / QC Comments
            </label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={technicianRemarks}
              onChange={(e) => setTechnicianRemarks(e.target.value)}
              placeholder="Analyzer verification note, dilution factor, hemolysis/lipemia check..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            Draft reports remain hidden from clinical &amp; patient views until verified by a Pathologist.
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
            >
              Close
            </button>
            {!isLocked && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSubmit(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSubmit(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Submit for Pathologist Verification
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
