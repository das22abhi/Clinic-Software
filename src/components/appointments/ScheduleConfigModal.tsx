import React, { useMemo, useState } from 'react';
import { AlertCircle, CalendarOff, Plus, Trash2, Users, X } from 'lucide-react';
import {
  createScheduleBlock,
  deleteScheduleBlock,
  getDoctorDailyCapacity,
} from '../../lib/clinicService';
import {
  getTodayIsoDate,
  type AppointmentRecord,
  type ClinicSettingsRecord,
  type ScheduleBlockRecord,
  type ScheduleBlockType,
  type StaffRoleRecord,
  type UserRole,
} from '../../types/clinic';

interface ScheduleConfigModalProps {
  open: boolean;
  onClose: () => void;
  scheduleBlocks: ScheduleBlockRecord[];
  doctors: StaffRoleRecord[];
  appointments: AppointmentRecord[];
  clinicSettings: ClinicSettingsRecord;
  effectiveRole: UserRole;
  actor: { uid: string; name: string; role: UserRole };
  onChanged: () => void;
}

export function ScheduleConfigModal({
  open,
  onClose,
  scheduleBlocks,
  doctors,
  appointments,
  clinicSettings,
  effectiveRole,
  actor,
  onChanged,
}: ScheduleConfigModalProps) {
  const today = getTodayIsoDate();
  const [tab, setTab] = useState<'leaves' | 'limits'>('leaves');
  const [blockType, setBlockType] = useState<ScheduleBlockType>(
    effectiveRole === 'doctor' ? 'doctor-leave' : 'clinic-holiday',
  );
  const [doctorId, setDoctorId] = useState(
    effectiveRole === 'doctor' ? actor.uid : doctors[0]?.uid || '',
  );
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canCreate = effectiveRole === 'admin' || effectiveRole === 'doctor';
  const defaultLimit = clinicSettings.defaultDailyAppointmentLimit ?? 30;
  const defaultFee = clinicSettings.defaultConsultationFee ?? 500;

  const sortedBlocks = useMemo(
    () => [...scheduleBlocks].sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [scheduleBlocks],
  );

  if (!open) return null;

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    setError(null);
    setSubmitting(true);
    try {
      const effectiveType: ScheduleBlockType =
        effectiveRole === 'doctor' ? 'doctor-leave' : blockType;
      const targetDocId =
        effectiveType === 'clinic-holiday'
          ? ''
          : effectiveRole === 'doctor'
            ? actor.uid
            : doctorId || doctors[0]?.uid || actor.uid;
      const targetDocName =
        effectiveType === 'clinic-holiday'
          ? 'All Clinic'
          : doctors.find((d) => d.uid === targetDocId)?.displayName || actor.name;

      await createScheduleBlock(actor, {
        blockType: effectiveType,
        doctorId: targetDocId,
        doctorName: targetDocName,
        startDate: startDate || today,
        endDate: endDate || startDate || today,
        title: title.trim() || (effectiveType === 'clinic-holiday' ? 'Clinic Holiday' : 'Doctor Leave'),
        notes: notes.trim(),
      });
      setTitle('');
      setNotes('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule block.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteBlock = async (block: ScheduleBlockRecord) => {
    setDeletingId(block.id);
    setError(null);
    try {
      await deleteScheduleBlock(actor, block);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete schedule block.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-6 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Doctor Leaves, Clinic Holidays &amp; Daily Limits
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Blocked dates automatically warn or skip standard bookings while permitting emergencies.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close schedule configuration"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setTab('leaves')}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'leaves'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CalendarOff className="w-3.5 h-3.5" />
            Leaves &amp; Holidays ({sortedBlocks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('limits')}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
              tab === 'limits'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Today&apos;s Daily Limits ({doctors.length})
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'leaves' ? (
            <>
              {canCreate && (
                <form
                  onSubmit={handleAddBlock}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-800">
                    {effectiveRole === 'doctor'
                      ? 'Add Personal Leave Date'
                      : 'Add Clinic Holiday or Doctor Leave'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {effectiveRole === 'admin' && (
                      <div>
                        <label htmlFor="blk-type" className="block text-xs font-medium text-slate-700 mb-1">
                          Block Type
                        </label>
                        <select
                          id="blk-type"
                          value={blockType}
                          onChange={(e) => setBlockType(e.target.value as ScheduleBlockType)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                        >
                          <option value="clinic-holiday">Clinic Holiday (All Doctors)</option>
                          <option value="doctor-leave">Doctor Leave (Specific Physician)</option>
                        </select>
                      </div>
                    )}

                    {(effectiveRole === 'doctor' || blockType === 'doctor-leave') && (
                      <div>
                        <label htmlFor="blk-doc" className="block text-xs font-medium text-slate-700 mb-1">
                          Physician
                        </label>
                        {effectiveRole === 'doctor' ? (
                          <input
                            id="blk-doc"
                            type="text"
                            value={actor.name}
                            disabled
                            className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                          />
                        ) : (
                          <select
                            id="blk-doc"
                            value={doctorId}
                            onChange={(e) => setDoctorId(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                          >
                            {doctors.map((d) => (
                              <option key={d.uid} value={d.uid}>
                                {d.displayName} {d.department ? `(${d.department})` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="blk-start" className="block text-xs font-medium text-slate-700 mb-1">
                        Start Date
                      </label>
                      <input
                        id="blk-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          if (endDate < e.target.value) setEndDate(e.target.value);
                        }}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="blk-end" className="block text-xs font-medium text-slate-700 mb-1">
                        End Date
                      </label>
                      <input
                        id="blk-end"
                        type="date"
                        value={endDate}
                        min={startDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="blk-title" className="block text-xs font-medium text-slate-700 mb-1">
                        Title / Reason
                      </label>
                      <input
                        id="blk-title"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={120}
                        placeholder="e.g., Diwali Holiday, Conference"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={300}
                      placeholder="Optional note (e.g., covering doctor or clinic reopening time)"
                      className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {submitting ? 'Saving...' : 'Add Schedule Block'}
                    </button>
                  </div>
                </form>
              )}

              {/* Active Schedule Blocks List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Configured Leaves &amp; Holidays
                </div>
                {sortedBlocks.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    No doctor leaves or clinic holidays configured.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {sortedBlocks.map((b) => {
                      const canDelete =
                        effectiveRole === 'admin' ||
                        (effectiveRole === 'doctor' &&
                          b.blockType === 'doctor-leave' &&
                          b.doctorId === actor.uid);
                      return (
                        <div
                          key={b.id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {b.title}
                              <span
                                className={`ml-2 text-xs font-normal ${
                                  b.blockType === 'clinic-holiday'
                                    ? 'text-amber-700'
                                    : 'text-indigo-700'
                                }`}
                              >
                                · {b.blockType === 'clinic-holiday' ? 'Clinic Holiday' : b.doctorName}
                              </span>
                            </div>
                            <div className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                              {b.startDate === b.endDate
                                ? b.startDate
                                : `${b.startDate} to ${b.endDate}`}
                              {b.notes && (
                                <span className="font-sans text-slate-500"> · {b.notes}</span>
                              )}
                            </div>
                          </div>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={deletingId === b.id}
                              onClick={() => void handleDeleteBlock(b)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md shrink-0"
                              title="Remove leave / holiday"
                              aria-label="Remove schedule block"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Clinic default daily limit:{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">{defaultLimit}</strong>{' '}
                  appointments/doctor · Default consultation fee:{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">₹{defaultFee}</strong>
                </span>
                <span className="text-[11px] text-slate-500">
                  Admin can adjust clinic defaults in Clinic Settings or per doctor in Staff &amp; Users.
                </span>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                {doctors.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No active physicians registered.
                  </div>
                ) : (
                  doctors.map((docItem) => {
                    const cap = getDoctorDailyCapacity(
                      appointments,
                      docItem.uid,
                      today,
                      docItem.dailyAppointmentLimit,
                      defaultLimit,
                    );
                    const pct = Math.min(100, Math.round((cap.bookedCount / cap.limit) * 100));
                    const fee =
                      docItem.consultationFee && docItem.consultationFee > 0
                        ? docItem.consultationFee
                        : defaultFee;

                    return (
                      <div key={docItem.uid} className="px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {docItem.displayName}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {docItem.department || docItem.specialization || 'General Medicine'} ·
                              Fee <span className="font-mono tabular-nums">₹{fee}</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-sm font-semibold font-mono tabular-nums ${
                                cap.isFull ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {cap.bookedCount} / {cap.limit}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {cap.isFull
                                ? 'Daily limit full (Waitlist)'
                                : `${cap.remaining} slots left today`}
                            </div>
                          </div>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              cap.isFull
                                ? 'bg-red-600'
                                : pct >= 80
                                  ? 'bg-amber-500'
                                  : 'bg-teal-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
