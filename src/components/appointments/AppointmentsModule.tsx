import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpCircle,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Edit3,
  History,
  LayoutGrid,
  List,
  LogOut,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Repeat,
  Search,
  Share2,
  Siren,
  Stethoscope,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { isAdminRole } from '../../lib/rbac';
import { useToast } from '../ui/ToastProvider';
import {
  autoGenerateInvoiceForAppointment,
  checkDuplicateAppointment,
  computeEstimatedWaitMinutes,
  createAppointment,
  createRecurringAppointments,
  deleteAppointment,
  fetchAllClinicPatients,
  fetchAppointments,
  fetchPatientById,
  fetchPrescriptionById,
  fetchScheduleBlocks,
  findScheduleConflict,
  formatCurrentTimeLabel,
  generateRecurringDates,
  getDoctorDailyCapacity,
  getPriorityRank,
  resolveReferralTarget,
  updateAppointment,
} from '../../lib/clinicService';
import {
  getOffsetIsoDate,
  getTodayIsoDate,
  maskMobileNumber,
  type AppointmentPriority,
  type AppointmentRecord,
  type AppointmentStatus,
  type AppointmentVisitType,
  type CommunicationChannel,
  type PatientRecord,
  type PrescriptionRecord,
  type RecurrenceRule,
  type ScheduleBlockRecord,
} from '../../types/clinic';
import { AppointmentCalendarView } from './AppointmentCalendarView';
import { ScheduleConfigModal } from './ScheduleConfigModal';
import { WalkInRegistrationModal } from './WalkInRegistrationModal';

const VISIT_TYPES: AppointmentVisitType[] = [
  'OPD',
  'Follow-up',
  'Consultation',
  'Walk-in',
  'Emergency',
  'Referral',
  'Procedure',
  'Review',
];

const STANDARD_DEPARTMENTS = [
  'General Medicine',
  'Cardiology',
  'Endocrinology & Diabetology',
  'Orthopedics',
  'Neurology',
  'Dermatology',
  'ENT',
  'Ophthalmology',
  'Gynecology & Obstetrics',
  'Pediatrics',
  'Gastroenterology',
  'Pulmonology',
  'Nephrology',
  'Urology',
  'Psychiatry',
  'General Surgery',
  'Physiotherapy',
];

const TIME_SLOTS = [
  'Walk-in',
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '12:30 PM',
  '02:00 PM',
  '03:00 PM',
  '04:00 PM',
  '04:30 PM',
  '05:00 PM',
  '05:30 PM',
  '06:00 PM',
  '06:30 PM',
  '07:00 PM',
];

const STATUS_META: Record<AppointmentStatus, { label: string; cls: string }> = {
  waitlisted: { label: 'Waitlisted', cls: 'text-purple-700' },
  scheduled: { label: 'Scheduled', cls: 'text-sky-700' },
  'checked-in': { label: 'Checked-In', cls: 'text-amber-700' },
  'in-consultation': { label: 'In Consultation', cls: 'text-teal-700' },
  completed: { label: 'Completed', cls: 'text-emerald-700' },
  cancelled: { label: 'Cancelled', cls: 'text-slate-400' },
};

const RECURRENCE_LABELS: Record<RecurrenceRule, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
};

function formatWaitLabel(minutes: number, priority?: AppointmentPriority): string {
  if (priority === 'emergency') return 'Immediate';
  if (minutes <= 0) return 'Next up';
  if (minutes < 60) return `~${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `~${hrs}h ${rem}m` : `~${hrs}h`;
}

// =============================================================================
// Appointment Booking / Rescheduling Modal
// (Duplicate Prevention, Daily Limits, Leaves, Waitlist, Recurrence, Auto-Confirm)
// =============================================================================

interface AppointmentFormModalProps {
  open: boolean;
  editingAppointment: AppointmentRecord | null;
  initialPatient?: PatientRecord | null;
  initialDate?: string;
  initialTimeSlot?: string;
  initialPriority?: AppointmentPriority;
  onClose: () => void;
  onSaved: () => void;
  onRegisterPatient?: () => void;
}

export function AppointmentFormModal({
  open,
  editingAppointment,
  initialPatient,
  initialDate,
  initialTimeSlot,
  initialPriority,
  onClose,
  onSaved,
  onRegisterPatient,
}: AppointmentFormModalProps) {
  const {
    user,
    effectiveRole,
    effectiveDoctorId,
    effectiveDoctorName,
    allDoctors,
    staffProfile,
    clinicSettings,
  } = useAuth();
  const { notify } = useToast();

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [existingAppointments, setExistingAppointments] = useState<AppointmentRecord[]>([]);
  const [scheduleBlocks, setScheduleBlocks] = useState<ScheduleBlockRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [department, setDepartment] = useState('');
  const [appointmentDate, setAppointmentDate] = useState(getTodayIsoDate());
  const [timeSlot, setTimeSlot] = useState('10:00 AM');
  const [visitType, setVisitType] = useState<AppointmentVisitType>('OPD');
  const [priority, setPriority] = useState<AppointmentPriority>('normal');
  const [status, setStatus] = useState<AppointmentStatus>('scheduled');
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>('none');
  const [recurrenceCount, setRecurrenceCount] = useState(4);
  const [autoConfirm, setAutoConfirm] = useState(true);
  const [confirmationChannel, setConfirmationChannel] = useState<CommunicationChannel>('whatsapp');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadModalData = async () => {
      setLoadingData(true);
      setError(null);
      try {
        const [patList, aptList, blocks] = await Promise.all([
          fetchAllClinicPatients(effectiveRole),
          fetchAppointments(effectiveRole, { includeAllDoctors: true }),
          fetchScheduleBlocks(effectiveRole),
        ]);
        if (cancelled) return;
        setPatients(patList);
        setExistingAppointments(aptList);
        setScheduleBlocks(blocks);

        if (editingAppointment) {
          setSelectedPatientId(editingAppointment.patientId);
          setDoctorId(editingAppointment.doctorId);
          setDepartment(editingAppointment.department);
          setAppointmentDate(editingAppointment.appointmentDate);
          setTimeSlot(editingAppointment.timeSlot || 'Walk-in');
          setVisitType(editingAppointment.visitType);
          setPriority(editingAppointment.priority || 'normal');
          setStatus(editingAppointment.status);
          setRecurrenceRule(editingAppointment.recurrenceRule || 'none');
          setRecurrenceCount(1);
          setAutoConfirm(editingAppointment.confirmationStatus === 'confirmed');
          setConfirmationChannel(editingAppointment.confirmationChannel || 'whatsapp');
          setReason(editingAppointment.reason || '');
        } else {
          const defaultPat = initialPatient || patList[0] || null;
          setSelectedPatientId(defaultPat?.id || '');
          const defaultDocId =
            effectiveRole === 'doctor'
              ? effectiveDoctorId
              : defaultPat?.assignedDoctorId || allDoctors[0]?.uid || user.uid;
          const docObj = allDoctors.find((d) => d.uid === defaultDocId);
          setDoctorId(defaultDocId);
          setDepartment(docObj?.department || '');
          setAppointmentDate(initialDate || getTodayIsoDate());
          setTimeSlot(
            initialPriority === 'emergency' ? 'Emergency' : initialTimeSlot || '10:00 AM',
          );
          setVisitType(initialPriority === 'emergency' ? 'Emergency' : 'OPD');
          setPriority(initialPriority || 'normal');
          setStatus(initialPriority === 'emergency' ? 'checked-in' : 'scheduled');
          setRecurrenceRule('none');
          setRecurrenceCount(4);
          setAutoConfirm(clinicSettings.autoConfirmAppointments !== false);
          setConfirmationChannel(
            clinicSettings.whatsappEnabled
              ? 'whatsapp'
              : clinicSettings.smsEnabled
                ? 'sms'
                : clinicSettings.emailEnabled
                  ? 'email'
                  : 'whatsapp',
          );
          setReason('');
        }
        setPatientSearch('');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load booking data.');
        }
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    };
    void loadModalData();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    editingAppointment,
    initialPatient,
    initialDate,
    initialTimeSlot,
    initialPriority,
    effectiveRole,
    effectiveDoctorId,
    allDoctors,
    user.uid,
    clinicSettings.autoConfirmAppointments,
    clinicSettings.whatsappEnabled,
    clinicSettings.smsEnabled,
    clinicSettings.emailEnabled,
  ]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.uhid.toLowerCase().includes(q) ||
        p.mobile.toLowerCase().includes(q),
    );
  }, [patients, patientSearch]);

  const resolvedDoctorId = effectiveRole === 'doctor' ? effectiveDoctorId : doctorId || user.uid;
  const resolvedDoctorObj = useMemo(
    () => allDoctors.find((d) => d.uid === resolvedDoctorId),
    [allDoctors, resolvedDoctorId],
  );
  const targetDate = appointmentDate || getTodayIsoDate();

  // Live Leave / Holiday conflict check
  const scheduleConflict = useMemo(
    () => findScheduleConflict(scheduleBlocks, resolvedDoctorId, targetDate),
    [scheduleBlocks, resolvedDoctorId, targetDate],
  );

  // Live Daily Appointment Limit check
  const dailyCapacity = useMemo(
    () =>
      getDoctorDailyCapacity(
        existingAppointments,
        resolvedDoctorId,
        targetDate,
        resolvedDoctorObj?.dailyAppointmentLimit,
        clinicSettings.defaultDailyAppointmentLimit ?? 30,
      ),
    [
      existingAppointments,
      resolvedDoctorId,
      targetDate,
      resolvedDoctorObj,
      clinicSettings.defaultDailyAppointmentLimit,
    ],
  );

  // Live Duplicate Appointment check
  const duplicateCheck = useMemo(() => {
    const targetPatientId = editingAppointment?.patientId || selectedPatientId;
    if (!targetPatientId || !resolvedDoctorId || !targetDate) {
      return {
        exactPatientDuplicate: null,
        sameDayDoctorDuplicate: null,
        slotTakenByOther: null,
      };
    }
    return checkDuplicateAppointment(existingAppointments, {
      patientId: targetPatientId,
      doctorId: resolvedDoctorId,
      appointmentDate: targetDate,
      timeSlot: timeSlot.trim() || 'Walk-in',
      excludeAppointmentId: editingAppointment?.id,
    });
  }, [
    existingAppointments,
    editingAppointment,
    selectedPatientId,
    resolvedDoctorId,
    targetDate,
    timeSlot,
  ]);

  const recurringPreviewDates = useMemo(() => {
    if (editingAppointment || recurrenceRule === 'none') return [];
    return generateRecurringDates(targetDate, recurrenceRule, recurrenceCount);
  }, [editingAppointment, recurrenceRule, targetDate, recurrenceCount]);

  if (!open) return null;

  const isEmergency = priority === 'emergency' || visitType === 'Emergency';

  const handleDoctorChange = (nextDoctorId: string) => {
    setDoctorId(nextDoctorId);
    const docObj = allDoctors.find((d) => d.uid === nextDoctorId);
    if (docObj?.department) {
      setDepartment(docObj.department);
    }
  };

  const handlePriorityChange = (nextPriority: AppointmentPriority) => {
    setPriority(nextPriority);
    if (nextPriority === 'emergency' && !editingAppointment) {
      setVisitType('Emergency');
      setStatus('checked-in');
      if (timeSlot === '10:00 AM' || timeSlot === 'Walk-in') {
        setTimeSlot('Emergency');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const chosenPatient =
      patients.find((p) => p.id === selectedPatientId) || initialPatient || patients[0] || null;
    if (!chosenPatient && !editingAppointment) {
      setError('Please register or select a patient first to book an appointment.');
      return;
    }

    // 1. Block exact or same-day patient+doctor duplicate (unless Emergency or Cancelled)
    if (!isEmergency && status !== 'cancelled') {
      if (duplicateCheck.exactPatientDuplicate) {
        setError(
          `Duplicate appointment blocked: ${chosenPatient?.fullName || 'This patient'} already has ${duplicateCheck.exactPatientDuplicate.tokenNumber} on ${targetDate} at ${duplicateCheck.exactPatientDuplicate.timeSlot}.`,
        );
        return;
      }
      if (duplicateCheck.sameDayDoctorDuplicate) {
        setError(
          `Duplicate appointment blocked: this patient already has an active appointment (${duplicateCheck.sameDayDoctorDuplicate.tokenNumber}) with this doctor on ${targetDate}.`,
        );
        return;
      }
      if (duplicateCheck.slotTakenByOther && status !== 'waitlisted') {
        setError(
          `Time slot ${timeSlot} is already booked (${duplicateCheck.slotTakenByOther.tokenNumber}). Choose another time slot or set Queue Status to Waitlisted.`,
        );
        return;
      }
    }

    // 2. Block clinic holiday / doctor leave for standard single booking (unless Emergency or Cancelled)
    if (
      scheduleConflict &&
      !isEmergency &&
      status !== 'cancelled' &&
      (editingAppointment || recurrenceRule === 'none')
    ) {
      setError(
        `${
          scheduleConflict.blockType === 'clinic-holiday' ? 'Clinic Holiday' : 'Doctor on Leave'
        } (${scheduleConflict.title}) on ${targetDate}. Select another date/physician or switch priority to Emergency.`,
      );
      return;
    }

    // 3. Enforce daily appointment limit for standard new bookings (offer Waitlist)
    if (
      !editingAppointment &&
      recurrenceRule === 'none' &&
      dailyCapacity.isFull &&
      !isEmergency &&
      status !== 'waitlisted'
    ) {
      setError(
        `Daily appointment limit (${dailyCapacity.limit}/${dailyCapacity.limit}) reached for this doctor on ${targetDate}. Switch Queue Status to Waitlisted or mark as Emergency.`,
      );
      return;
    }

    const docObj = allDoctors.find((d) => d.uid === doctorId);
    const resolvedDoctorName =
      effectiveRole === 'doctor'
        ? effectiveDoctorName
        : docObj?.displayName || chosenPatient?.assignedDoctorName || '';
    const resolvedDept = department.trim() || docObj?.department || '';

    setSubmitting(true);
    try {
      const actor = {
        uid: user.uid,
        name: staffProfile?.displayName || user.displayName || 'Staff',
        role: effectiveRole,
      };
      if (editingAppointment) {
        await updateAppointment(actor, editingAppointment, {
          doctorId: resolvedDoctorId,
          doctorName: resolvedDoctorName,
          department: resolvedDept,
          appointmentDate: targetDate,
          timeSlot: timeSlot.trim() || 'Walk-in',
          visitType,
          priority,
          status,
          ...(status === 'checked-in' && !editingAppointment.checkedInAt
            ? { checkedInAt: formatCurrentTimeLabel() }
            : {}),
          ...(status === 'completed' && !editingAppointment.checkedOutAt
            ? { checkedOutAt: formatCurrentTimeLabel() }
            : {}),
          ...(autoConfirm && editingAppointment.confirmationStatus !== 'confirmed'
            ? {
                confirmationStatus: 'confirmed',
                confirmationChannel,
                confirmedAt: formatCurrentTimeLabel(),
              }
            : {}),
          reason,
        });
        notify(`Updated appointment ${editingAppointment.tokenNumber}.`);
      } else if (chosenPatient && recurrenceRule !== 'none' && recurrenceCount > 1) {
        const result = await createRecurringAppointments(actor, chosenPatient, {
          doctorId: resolvedDoctorId,
          doctorName: resolvedDoctorName,
          department: resolvedDept,
          startDate: targetDate,
          timeSlot: timeSlot.trim() || 'Walk-in',
          visitType,
          priority,
          recurrenceRule,
          occurrences: recurrenceCount,
          reason,
          autoConfirm,
          existingAppointments,
          scheduleBlocks,
          clinicSettings,
          doctorLimit: resolvedDoctorObj?.dailyAppointmentLimit,
        });
        if (result.created.length === 0) {
          setError(
            `No recurring appointments could be created (${result.skipped
              .map((s) => `${s.date}: ${s.reason}`)
              .join('; ')}).`,
          );
          setSubmitting(false);
          return;
        }
        notify(
          `Booked ${result.created.length} recurring appointment${result.created.length > 1 ? 's' : ''}${
            result.skipped.length > 0 ? ` (${result.skipped.length} skipped due to leave/conflict)` : ''
          }.`,
        );
      } else if (chosenPatient) {
        const created = await createAppointment(actor, chosenPatient, {
          doctorId: resolvedDoctorId,
          doctorName: resolvedDoctorName,
          department: resolvedDept,
          appointmentDate: targetDate,
          timeSlot: timeSlot.trim() || 'Walk-in',
          visitType,
          priority,
          status,
          autoConfirm,
          confirmationChannel,
          reason,
          existingAppointments,
        });
        notify(
          `${
            created.status === 'waitlisted'
              ? `Added ${created.patientName} to waiting list (${created.tokenNumber}).`
              : `Confirmed ${created.tokenNumber} for ${created.patientName} on ${created.appointmentDate}.`
          }`,
        );
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save appointment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl my-6 overflow-hidden">
        <div
          className={`px-6 py-4 border-b flex items-center justify-between ${
            isEmergency ? 'bg-red-50/70 border-red-200' : 'border-slate-200'
          }`}
        >
          <div>
            <h2 className={`text-base font-semibold ${isEmergency ? 'text-red-900' : 'text-slate-900'}`}>
              {editingAppointment
                ? `Edit Appointment — ${editingAppointment.tokenNumber}`
                : isEmergency
                  ? 'Emergency Appointment Booking'
                  : 'Book Clinic Appointment'}
            </h2>
            <p className={`text-xs mt-0.5 ${isEmergency ? 'text-red-700' : 'text-slate-500'}`}>
              {editingAppointment
                ? `${editingAppointment.patientName} (${editingAppointment.patientUhid})`
                : 'Auto-assigns token, checks duplicates, doctor leaves, and daily limits.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close appointment form"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {loadingData ? (
            <div className="space-y-3">
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : (
            <>
              {/* Priority Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">Queue Priority</span>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'normal' as const, label: 'Normal', activeCls: 'bg-white text-slate-900' },
                      { id: 'urgent' as const, label: 'Urgent', activeCls: 'bg-amber-600 text-white' },
                      { id: 'emergency' as const, label: 'Emergency', activeCls: 'bg-red-700 text-white' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePriorityChange(p.id)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        priority === p.id ? `${p.activeCls} shadow-xs` : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {!editingAppointment && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="apt-patient" className="text-xs font-medium text-slate-700">
                      Patient
                    </label>
                    {onRegisterPatient && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onRegisterPatient();
                        }}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        + Register New Patient
                      </button>
                    )}
                  </div>
                  <input
                    type="search"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Filter patient by name, UHID, or mobile..."
                    aria-label="Filter patients"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                  />
                  <select
                    id="apt-patient"
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  >
                    {filteredPatients.length === 0 ? (
                      <option value="">No patients found</option>
                    ) : (
                      filteredPatients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.uhid} — {p.fullName} ({p.age}y {p.gender}
                          {p.mobile ? ` · ${p.mobile}` : ''})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="apt-date" className="text-xs font-medium text-slate-700">
                      Appointment Date
                    </label>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAppointmentDate(getTodayIsoDate())}
                        className="text-teal-700 hover:text-teal-900 font-medium"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => setAppointmentDate(getOffsetIsoDate(1))}
                        className="text-slate-500 hover:text-slate-800 font-medium"
                      >
                        Tomorrow
                      </button>
                    </div>
                  </div>
                  <input
                    id="apt-date"
                    type="date"
                    value={appointmentDate}
                    onChange={(e) => setAppointmentDate(e.target.value)}
                    disabled={Boolean(editingAppointment && effectiveRole === 'doctor')}
                    className="w-full px-3 py-2 text-sm font-mono bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>

                <div>
                  <label htmlFor="apt-slot" className="block text-xs font-medium text-slate-700 mb-1">
                    Time Slot
                  </label>
                  <input
                    id="apt-slot"
                    type="text"
                    list="apt-time-slots"
                    value={timeSlot}
                    onChange={(e) => setTimeSlot(e.target.value)}
                    disabled={Boolean(editingAppointment && effectiveRole === 'doctor')}
                    maxLength={32}
                    placeholder="e.g., 10:30 AM or Walk-in"
                    className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
                  />
                  <datalist id="apt-time-slots">
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="apt-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                    Consulting Physician
                  </label>
                  {effectiveRole === 'doctor' ? (
                    <input
                      id="apt-doctor"
                      type="text"
                      value={effectiveDoctorName}
                      disabled
                      className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                    />
                  ) : (
                    <select
                      id="apt-doctor"
                      value={doctorId}
                      onChange={(e) => handleDoctorChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      {allDoctors.length === 0 ? (
                        <option value={user.uid}>Default Clinic Physician</option>
                      ) : (
                        allDoctors.map((d) => (
                          <option key={d.uid} value={d.uid}>
                            {d.displayName} {d.department ? `(${d.department})` : ''}
                          </option>
                        ))
                      )}
                    </select>
                  )}
                </div>

                <div>
                  <label htmlFor="apt-dept" className="block text-xs font-medium text-slate-700 mb-1">
                    Department
                  </label>
                  <input
                    id="apt-dept"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    disabled={Boolean(editingAppointment && effectiveRole === 'doctor')}
                    maxLength={100}
                    placeholder="e.g., General Medicine, Diabetology"
                    className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              {/* Live Guardrails: Leave / Holiday, Daily Cap & Duplicate Detection */}
              <div className="space-y-2">
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">
                    Daily limit on <span className="font-mono">{targetDate}</span>
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      dailyCapacity.isFull ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {dailyCapacity.bookedCount} / {dailyCapacity.limit} booked
                    {dailyCapacity.isFull ? ' (Full)' : ` · ${dailyCapacity.remaining} open`}
                  </span>
                </div>

                {scheduleConflict && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">
                        {scheduleConflict.blockType === 'clinic-holiday'
                          ? 'Clinic Holiday'
                          : 'Doctor on Leave'}
                        :
                      </span>{' '}
                      {scheduleConflict.title} ({scheduleConflict.startDate}
                      {scheduleConflict.endDate !== scheduleConflict.startDate
                        ? ` to ${scheduleConflict.endDate}`
                        : ''}
                      ).{' '}
                      {isEmergency
                        ? 'Emergency priority will override this block.'
                        : 'Choose another date or switch priority to Emergency.'}
                    </div>
                  </div>
                )}

                {!isEmergency &&
                  (duplicateCheck.exactPatientDuplicate || duplicateCheck.sameDayDoctorDuplicate) && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold">Duplicate Appointment Detected:</span> This
                        patient already has{' '}
                        <span className="font-mono font-semibold">
                          {(duplicateCheck.exactPatientDuplicate || duplicateCheck.sameDayDoctorDuplicate)?.tokenNumber}
                        </span>{' '}
                        booked with this physician on {targetDate}.
                      </div>
                    </div>
                  )}

                {!isEmergency && duplicateCheck.slotTakenByOther && status !== 'waitlisted' && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>
                      Slot <strong className="font-mono">{timeSlot}</strong> is already taken by{' '}
                      <span className="font-mono">{duplicateCheck.slotTakenByOther.tokenNumber}</span>.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStatus('waitlisted')}
                      className="text-purple-800 font-semibold hover:underline whitespace-nowrap shrink-0"
                    >
                      Add to Waitlist
                    </button>
                  </div>
                )}

                {!editingAppointment && dailyCapacity.isFull && !isEmergency && status !== 'waitlisted' && (
                  <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 flex items-center justify-between gap-2">
                    <span>Daily appointment cap reached for this doctor.</span>
                    <button
                      type="button"
                      onClick={() => setStatus('waitlisted')}
                      className="px-2.5 py-1 bg-purple-700 text-white font-medium rounded-md hover:bg-purple-800 whitespace-nowrap shrink-0"
                    >
                      Place on Waiting List
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="apt-type" className="block text-xs font-medium text-slate-700 mb-1">
                    Visit Type
                  </label>
                  <select
                    id="apt-type"
                    value={visitType}
                    onChange={(e) => setVisitType(e.target.value as AppointmentVisitType)}
                    disabled={Boolean(editingAppointment && effectiveRole === 'doctor')}
                    className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
                  >
                    {VISIT_TYPES.map((vt) => (
                      <option key={vt} value={vt}>
                        {vt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="apt-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Queue Status
                  </label>
                  <select
                    id="apt-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="checked-in">Checked-In (Waiting)</option>
                    <option value="waitlisted">Waitlisted (Waiting List)</option>
                    <option value="in-consultation">In Consultation</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              {/* Recurring Appointment Configuration (New Bookings Only) */}
              {!editingAppointment && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="apt-repeat" className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1">
                        <Repeat className="w-3.5 h-3.5 text-slate-500" />
                        Recurring Schedule
                      </label>
                      <select
                        id="apt-repeat"
                        value={recurrenceRule}
                        onChange={(e) => setRecurrenceRule(e.target.value as RecurrenceRule)}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      >
                        <option value="none">Does not repeat</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Bi-weekly (Every 14 days)</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>
                    {recurrenceRule !== 'none' && (
                      <div>
                        <label htmlFor="apt-count" className="block text-xs font-medium text-slate-700 mb-1">
                          Total Occurrences (2–12)
                        </label>
                        <input
                          id="apt-count"
                          type="number"
                          min={2}
                          max={12}
                          value={recurrenceCount}
                          onChange={(e) =>
                            setRecurrenceCount(Math.max(2, Math.min(12, parseInt(e.target.value, 10) || 2)))
                          }
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                  {recurringPreviewDates.length > 1 && (
                    <div className="text-[11px] text-slate-600">
                      Scheduled dates:{' '}
                      <span className="font-mono text-slate-800">
                        {recurringPreviewDates.join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="apt-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Visit Reason / Chief Note (Optional)
                </label>
                <input
                  id="apt-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={300}
                  placeholder="e.g., Routine sugar check, fever follow-up, report review..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              {/* Automatic Appointment Confirmation */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoConfirm}
                    onChange={(e) => setAutoConfirm(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Auto-confirm appointment immediately
                </label>
                {autoConfirm && (
                  <select
                    value={confirmationChannel}
                    onChange={(e) => setConfirmationChannel(e.target.value as CommunicationChannel)}
                    aria-label="Confirmation channel"
                    className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                  >
                    <option value="whatsapp">via WhatsApp</option>
                    <option value="sms">via SMS</option>
                    <option value="email">via Email</option>
                  </select>
                )}
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-sm font-medium text-white disabled:opacity-60 rounded-lg ${
                    isEmergency
                      ? 'bg-red-700 hover:bg-red-800'
                      : status === 'waitlisted'
                        ? 'bg-purple-700 hover:bg-purple-800'
                        : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {submitting
                    ? 'Saving...'
                    : editingAppointment
                      ? 'Save Changes'
                      : recurrenceRule !== 'none'
                        ? `Book ${recurrenceCount} Recurring`
                        : status === 'waitlisted'
                          ? 'Add to Waiting List'
                          : isEmergency
                            ? 'Book Emergency'
                            : 'Confirm & Book'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// Quick Refer Patient Modal (Queues directly into Target Doctor / Dept Queue)
// =============================================================================

interface QuickReferralModalProps {
  sourceAppointment: AppointmentRecord | null;
  existingAppointments: AppointmentRecord[];
  onClose: () => void;
  onReferred: (message: string) => void;
}

function QuickReferralModal({
  sourceAppointment,
  existingAppointments,
  onClose,
  onReferred,
}: QuickReferralModalProps) {
  const { user, effectiveRole, effectiveDoctorName, allDoctors, staffProfile } = useAuth();
  const [targetDoctorId, setTargetDoctorId] = useState('');
  const [externalDoctorName, setExternalDoctorName] = useState('');
  const [externalMode, setExternalMode] = useState(false);
  const [targetDepartment, setTargetDepartment] = useState('');
  const [customDeptMode, setCustomDeptMode] = useState(false);
  const [referralDate, setReferralDate] = useState(getTodayIsoDate());
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceAppointment) return;
    setTargetDoctorId('');
    setExternalDoctorName('');
    setExternalMode(false);
    setTargetDepartment('');
    setCustomDeptMode(false);
    setReferralDate(getTodayIsoDate());
    setReason('');
    setError(null);
  }, [sourceAppointment]);

  const clinicDepartments = useMemo(() => {
    const unique = new Set<string>();
    allDoctors.forEach((d) => {
      if (d.department && d.department.trim()) unique.add(d.department.trim());
    });
    return Array.from(unique);
  }, [allDoctors]);

  const otherDepartments = useMemo(
    () =>
      STANDARD_DEPARTMENTS.filter(
        (d) => !clinicDepartments.some((cd) => cd.toLowerCase() === d.toLowerCase()),
      ),
    [clinicDepartments],
  );

  if (!sourceAppointment) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!targetDoctorId && !targetDepartment.trim() && !externalDoctorName.trim()) {
      setError('Select a clinic doctor, department, or enter an external specialist to queue the referral.');
      return;
    }

    setSubmitting(true);
    try {
      const patient = await fetchPatientById(sourceAppointment.patientId);
      if (!patient) {
        setError('Patient record could not be loaded.');
        return;
      }

      const resolved = resolveReferralTarget(
        allDoctors,
        externalMode ? '' : targetDoctorId,
        externalMode ? externalDoctorName : '',
        targetDepartment,
      );
      const today = getTodayIsoDate();
      const targetDate = referralDate || today;
      const referredByName = effectiveDoctorName || staffProfile?.displayName || user.displayName || 'Clinician';

      const created = await createAppointment(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Staff',
          role: effectiveRole,
        },
        patient,
        {
          doctorId: resolved.doctorId,
          doctorName: resolved.doctorName,
          department: resolved.department,
          appointmentDate: targetDate,
          timeSlot: 'Referral',
          visitType: 'Referral',
          status: targetDate === today ? 'checked-in' : 'scheduled',
          reason: reason.trim()
            ? `Referred by ${referredByName} — ${reason.trim()}`
            : `Referred by ${referredByName}`,
          referredByName,
          referredFromRx: sourceAppointment.rxNumber || undefined,
          existingAppointments,
        },
      );

      onReferred(
        `Queued ${sourceAppointment.patientName} (${created.tokenNumber}) in ${resolved.doctorName}${
          resolved.department ? ` · ${resolved.department}` : ''
        } for ${targetDate}.`,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue referral appointment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-6 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Refer Patient to Doctor / Department
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {sourceAppointment.patientName} ({sourceAppointment.patientUhid}) — adds immediately to target appointment queue
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close referral modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="qref-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                Target Clinic Doctor
              </label>
              <select
                id="qref-doctor"
                value={externalMode ? '__external__' : targetDoctorId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__external__') {
                    setExternalMode(true);
                    setTargetDoctorId('');
                    setExternalDoctorName('');
                  } else if (!val) {
                    setExternalMode(false);
                    setTargetDoctorId('');
                  } else {
                    const docObj = allDoctors.find((d) => d.uid === val);
                    setExternalMode(false);
                    setTargetDoctorId(val);
                    if (docObj?.department) {
                      setTargetDepartment(docObj.department);
                      setCustomDeptMode(false);
                    }
                  }
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="">Any Doctor / Dept Queue</option>
                {allDoctors.length > 0 && (
                  <optgroup label="Clinic Doctors">
                    {allDoctors.map((d) => (
                      <option key={d.uid} value={d.uid}>
                        {d.displayName} {d.department ? `(${d.department})` : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="__external__">External Specialist...</option>
              </select>
              {externalMode && (
                <input
                  type="text"
                  value={externalDoctorName}
                  onChange={(e) => setExternalDoctorName(e.target.value)}
                  maxLength={120}
                  placeholder="Enter external doctor name"
                  className="mt-2 w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              )}
            </div>

            <div>
              <label htmlFor="qref-dept" className="block text-xs font-medium text-slate-700 mb-1">
                Target Department
              </label>
              <select
                id="qref-dept"
                value={customDeptMode ? '__custom__' : targetDepartment}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setCustomDeptMode(true);
                    setTargetDepartment('');
                  } else {
                    setCustomDeptMode(false);
                    setTargetDepartment(val);
                  }
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="">Select department...</option>
                {clinicDepartments.length > 0 && (
                  <optgroup label="Clinic Departments">
                    {clinicDepartments.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Medical Specialties">
                  {otherDepartments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </optgroup>
                <option value="__custom__">Other / Custom Department...</option>
              </select>
              {customDeptMode && (
                <input
                  type="text"
                  value={targetDepartment}
                  onChange={(e) => setTargetDepartment(e.target.value)}
                  maxLength={100}
                  placeholder="Enter custom department"
                  className="mt-2 w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="qref-date" className="text-xs font-medium text-slate-700">
                Queue Date
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setReferralDate(getTodayIsoDate())}
                  className="text-teal-700 hover:text-teal-900 font-medium"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setReferralDate(getOffsetIsoDate(1))}
                  className="text-slate-500 hover:text-slate-800 font-medium"
                >
                  Tomorrow
                </button>
              </div>
            </div>
            <input
              id="qref-date"
              type="date"
              value={referralDate}
              onChange={(e) => setReferralDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="qref-reason" className="block text-xs font-medium text-slate-700 mb-1">
              Referral Note / Reason (Optional)
            </label>
            <input
              id="qref-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={240}
              placeholder="e.g., ECG evaluation, diabetic foot review, specialist opinion..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
            />
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 rounded-lg"
            >
              <Share2 className="w-4 h-4" />
              {submitting ? 'Queuing Referral...' : 'Queue Referral'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// Main Appointment-Wise Queue, Live Status & Calendar View
// =============================================================================

interface AppointmentsViewProps {
  onBookAppointment: (initialPatient?: PatientRecord) => void;
  onEditAppointment: (appointment: AppointmentRecord) => void;
  onOpenPatientHistory: (patientId: string) => void;
  onStartConsultation?: (patient: PatientRecord, appointment: AppointmentRecord) => void;
  onResumePrescription?: (prescription: PrescriptionRecord) => void;
  onPrintPrescription?: (prescription: PrescriptionRecord, patient?: PatientRecord | null) => void;
  refreshKey: number;
}

export function AppointmentsView({
  onBookAppointment,
  onEditAppointment,
  onOpenPatientHistory,
  onStartConsultation,
  onResumePrescription,
  onPrintPrescription,
  refreshKey,
}: AppointmentsViewProps) {
  const {
    user,
    effectiveRole,
    effectiveDoctorId,
    effectiveDoctorName,
    allDoctors,
    staffProfile,
    clinicSettings,
  } = useAuth();
  const { notify } = useToast();

  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [scheduleBlocks, setScheduleBlocks] = useState<ScheduleBlockRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [referralBanner, setReferralBanner] = useState<string | null>(null);
  const [referringAppointment, setReferringAppointment] = useState<AppointmentRecord | null>(null);
  const [walkInMode, setWalkInMode] = useState<'walkin' | 'emergency' | null>(null);
  const [scheduleConfigOpen, setScheduleConfigOpen] = useState(false);
  const [calendarBookingPrefill, setCalendarBookingPrefill] = useState<{
    date: string;
    timeSlot?: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedConfirmId, setCopiedConfirmId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const effectiveDoctorDepartment =
    allDoctors.find((d) => d.uid === effectiveDoctorId)?.department ||
    staffProfile?.department ||
    '';

  // Filters & View Mode
  const today = getTodayIsoDate();
  const tomorrow = getOffsetIsoDate(1);
  const [viewMode, setViewMode] = useState<'table' | 'board' | 'calendar'>('table');
  const [dateMode, setDateMode] = useState<'today' | 'tomorrow' | 'all' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(today);
  const [calendarDate, setCalendarDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState<'all' | 'waiting' | AppointmentStatus>('all');
  const [doctorFilter, setDoctorFilter] = useState<string>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [referralsOnly, setReferralsOnly] = useState(false);
  const [doctorScope, setDoctorScope] = useState<'mine' | 'all'>('mine');
  const [searchQuery, setSearchQuery] = useState('');

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, blocks] = await Promise.all([
        fetchAppointments(effectiveRole, {
          doctorId: effectiveDoctorId,
          doctorName: effectiveDoctorName,
          doctorDepartment: effectiveDoctorDepartment,
          includeAllDoctors: effectiveRole !== 'doctor' || doctorScope === 'all',
        }),
        fetchScheduleBlocks(effectiveRole),
      ]);
      setAppointments(list);
      setScheduleBlocks(blocks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load clinic appointments.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole, effectiveDoctorId, effectiveDoctorName, effectiveDoctorDepartment, doctorScope]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments, refreshKey]);

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    allDoctors.forEach((d) => {
      if (d.department && d.department.trim()) set.add(d.department.trim());
    });
    appointments.forEach((a) => {
      if (a.department && a.department.trim()) set.add(a.department.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allDoctors, appointments]);

  const activeDateString =
    dateMode === 'today' ? today : dateMode === 'tomorrow' ? tomorrow : dateMode === 'custom' ? customDate : '';

  const liveStatusDate = activeDateString || today;

  const dateScopedAppointments = useMemo(() => {
    if (!activeDateString) return appointments;
    return appointments.filter((a) => a.appointmentDate === activeDateString);
  }, [appointments, activeDateString]);

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateScopedAppointments
      .filter((apt) => {
        if (statusFilter === 'waiting') {
          if (apt.status !== 'scheduled' && apt.status !== 'checked-in') return false;
        } else if (statusFilter !== 'all' && apt.status !== statusFilter) {
          return false;
        }
        if (referralsOnly && apt.visitType !== 'Referral') return false;
        if (effectiveRole !== 'doctor' && doctorFilter !== 'all' && apt.doctorId !== doctorFilter) {
          return false;
        }
        if (
          departmentFilter !== 'all' &&
          (apt.department || '').trim().toLowerCase() !== departmentFilter.toLowerCase()
        ) {
          return false;
        }
        if (!q) return true;
        return (
          apt.tokenNumber.toLowerCase().includes(q) ||
          apt.patientUhid.toLowerCase().includes(q) ||
          apt.patientName.toLowerCase().includes(q) ||
          apt.patientMobile.toLowerCase().includes(q) ||
          apt.doctorName.toLowerCase().includes(q) ||
          apt.department.toLowerCase().includes(q) ||
          apt.reason.toLowerCase().includes(q) ||
          (apt.referredByName || '').toLowerCase().includes(q) ||
          (apt.referredFromRx || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pr = getPriorityRank(a.priority) - getPriorityRank(b.priority);
        if (pr !== 0) return pr;
        if (a.appointmentDate !== b.appointmentDate) {
          return b.appointmentDate.localeCompare(a.appointmentDate);
        }
        return a.tokenNumber.localeCompare(b.tokenNumber);
      });
  }, [
    dateScopedAppointments,
    statusFilter,
    referralsOnly,
    doctorFilter,
    departmentFilter,
    effectiveRole,
    searchQuery,
  ]);

  // Calendar-filtered appointments (respects doctor/dept/search but spans all dates)
  const calendarAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appointments.filter((apt) => {
      if (effectiveRole !== 'doctor' && doctorFilter !== 'all' && apt.doctorId !== doctorFilter) {
        return false;
      }
      if (
        departmentFilter !== 'all' &&
        (apt.department || '').trim().toLowerCase() !== departmentFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        apt.tokenNumber.toLowerCase().includes(q) ||
        apt.patientName.toLowerCase().includes(q) ||
        apt.patientUhid.toLowerCase().includes(q) ||
        apt.doctorName.toLowerCase().includes(q)
      );
    });
  }, [appointments, effectiveRole, doctorFilter, departmentFilter, searchQuery]);

  const stats = useMemo(() => {
    const base = dateScopedAppointments;
    return {
      total: base.filter((a) => a.status !== 'cancelled').length,
      waiting: base.filter((a) => a.status === 'scheduled' || a.status === 'checked-in').length,
      emergencies: base.filter(
        (a) =>
          a.priority === 'emergency' &&
          a.status !== 'completed' &&
          a.status !== 'cancelled',
      ).length,
      inConsult: base.filter((a) => a.status === 'in-consultation').length,
      waitlisted: base.filter((a) => a.status === 'waitlisted').length,
      completed: base.filter((a) => a.status === 'completed').length,
      referrals: base.filter((a) => a.visitType === 'Referral' && a.status !== 'cancelled').length,
    };
  }, [dateScopedAppointments]);

  // Live Consultation Status cards per active physician for liveStatusDate
  const liveDoctorStatusCards = useMemo(() => {
    const visibleDocs =
      effectiveRole === 'doctor' && doctorScope === 'mine'
        ? allDoctors.filter((d) => d.uid === effectiveDoctorId)
        : doctorFilter !== 'all'
          ? allDoctors.filter((d) => d.uid === doctorFilter)
          : allDoctors;

    const avgMins = clinicSettings.avgConsultationMinutes ?? 15;
    const defaultCap = clinicSettings.defaultDailyAppointmentLimit ?? 30;
    const dayList = appointments.filter(
      (a) => a.appointmentDate === liveStatusDate && a.status !== 'cancelled',
    );

    return visibleDocs.map((docItem) => {
      const docApts = dayList.filter((a) => a.doctorId === docItem.uid);
      const nowServing = docApts.find((a) => a.status === 'in-consultation') || null;
      const waitingList = docApts.filter(
        (a) => a.status === 'checked-in' || a.status === 'scheduled',
      );
      const emergencyWaiting = waitingList.filter((a) => a.priority === 'emergency').length;
      const waitlistedCount = docApts.filter((a) => a.status === 'waitlisted').length;
      const cap = getDoctorDailyCapacity(
        appointments,
        docItem.uid,
        liveStatusDate,
        docItem.dailyAppointmentLimit,
        defaultCap,
      );
      const conflict = findScheduleConflict(scheduleBlocks, docItem.uid, liveStatusDate);
      const estNextWait = (nowServing ? 1 : 0) * avgMins + waitingList.length * avgMins;

      return {
        doctor: docItem,
        nowServing,
        waitingCount: waitingList.length,
        emergencyWaiting,
        waitlistedCount,
        cap,
        conflict,
        estNextWait,
      };
    });
  }, [
    allDoctors,
    appointments,
    scheduleBlocks,
    liveStatusDate,
    effectiveRole,
    doctorScope,
    effectiveDoctorId,
    doctorFilter,
    clinicSettings.avgConsultationMinutes,
    clinicSettings.defaultDailyAppointmentLimit,
  ]);

  const actor = {
    uid: user.uid,
    name: staffProfile?.displayName || user.displayName || 'Staff',
    role: effectiveRole,
  };

  const handleStatusChange = async (apt: AppointmentRecord, nextStatus: AppointmentStatus) => {
    setBusyId(apt.id);
    setError(null);
    try {
      const nowLabel = formatCurrentTimeLabel();
      await updateAppointment(actor, apt, {
        status: nextStatus,
        ...(nextStatus === 'checked-in' && !apt.checkedInAt ? { checkedInAt: nowLabel } : {}),
        ...(nextStatus === 'in-consultation' && !apt.consultStartedAt
          ? { consultStartedAt: nowLabel }
          : {}),
        ...(nextStatus === 'completed' && !apt.checkedOutAt ? { checkedOutAt: nowLabel } : {}),
      });
      await loadAppointments();
      notify(`${apt.patientName} (${apt.tokenNumber}) marked ${STATUS_META[nextStatus].label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update appointment status.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePromoteWaitlist = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    setError(null);
    try {
      const nowLabel = formatCurrentTimeLabel();
      const targetStatus: AppointmentStatus =
        apt.appointmentDate === today ? 'checked-in' : 'scheduled';
      await updateAppointment(actor, apt, {
        status: targetStatus,
        ...(targetStatus === 'checked-in' ? { checkedInAt: nowLabel } : {}),
        confirmationStatus: 'confirmed',
        confirmedAt: nowLabel,
      });
      await loadAppointments();
      notify(
        `Promoted ${apt.patientName} (${apt.tokenNumber}) from Waitlist to ${
          targetStatus === 'checked-in' ? 'Checked-In Queue' : 'Scheduled'
        }.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to promote waitlisted appointment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEscalateEmergency = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    setError(null);
    try {
      const nowLabel = formatCurrentTimeLabel();
      await updateAppointment(actor, apt, {
        priority: 'emergency',
        ...(apt.status === 'scheduled' || apt.status === 'waitlisted'
          ? { status: 'checked-in', checkedInAt: apt.checkedInAt || nowLabel }
          : {}),
      });
      await loadAppointments();
      notify(`Escalated ${apt.patientName} (${apt.tokenNumber}) to EMERGENCY priority.`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to escalate appointment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckOut = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    setError(null);
    try {
      const nowLabel = formatCurrentTimeLabel();
      await updateAppointment(actor, apt, {
        status: 'completed',
        checkedOutAt: apt.checkedOutAt || nowLabel,
      });

      let invoiceMsg = '';
      if (clinicSettings.autoGenerateInvoiceOnCheckout !== false && !apt.billId) {
        const patient = await fetchPatientById(apt.patientId);
        if (patient) {
          const docRecord = allDoctors.find((d) => d.uid === apt.doctorId);
          const result = await autoGenerateInvoiceForAppointment(
            actor,
            apt,
            patient,
            clinicSettings,
            docRecord,
          );
          if (!result.alreadyExisted) {
            invoiceMsg = ` · Auto-invoice ${result.billNumber} created`;
          }
        }
      }

      await loadAppointments();
      notify(`Checked out ${apt.patientName} (${apt.tokenNumber}) at ${nowLabel}${invoiceMsg}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete patient check-out.');
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateInvoiceOnly = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    setError(null);
    try {
      const patient = await fetchPatientById(apt.patientId);
      if (!patient) {
        setError('Patient record could not be loaded to generate invoice.');
        return;
      }
      const docRecord = allDoctors.find((d) => d.uid === apt.doctorId);
      const res = await autoGenerateInvoiceForAppointment(
        actor,
        apt,
        patient,
        clinicSettings,
        docRecord,
      );
      await loadAppointments();
      notify(
        res.alreadyExisted
          ? `Invoice ${res.billNumber} is already linked.`
          : `Generated invoice ${res.billNumber} for ${apt.patientName}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate invoice.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyConfirmation = async (apt: AppointmentRecord) => {
    const clinicName = clinicSettings.clinicName || 'Clinic Script Studio';
    const msg = `${clinicName} — Appointment Confirmed\nPatient: ${apt.patientName} (${apt.patientUhid})\nToken: ${apt.tokenNumber}\nDoctor: ${apt.doctorName || 'Clinic Physician'}${apt.department ? ` (${apt.department})` : ''}\nDate & Slot: ${apt.appointmentDate} · ${apt.timeSlot || 'Walk-in'}\nStatus: ${STATUS_META[apt.status].label}`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedConfirmId(apt.id);
      notify(`Copied confirmation text for ${apt.tokenNumber}.`, 'info');
      window.setTimeout(() => setCopiedConfirmId((prev) => (prev === apt.id ? null : prev)), 2000);
    } catch {
      notify('Unable to copy confirmation message.', 'error');
    }
  };

  const handleStartConsultClick = async (apt: AppointmentRecord) => {
    if (!onStartConsultation || effectiveRole === 'receptionist') return;
    setBusyId(apt.id);
    setError(null);
    try {
      const pat = await fetchPatientById(apt.patientId);
      if (!pat) {
        setError('Patient record could not be loaded for this appointment.');
        return;
      }
      const claimingDeptReferral =
        effectiveRole === 'doctor' && apt.doctorId.startsWith('dept_');
      const nowLabel = formatCurrentTimeLabel();
      if (
        apt.status === 'scheduled' ||
        apt.status === 'checked-in' ||
        apt.status === 'waitlisted' ||
        claimingDeptReferral
      ) {
        await updateAppointment(actor, apt, {
          status: 'in-consultation',
          checkedInAt: apt.checkedInAt || nowLabel,
          consultStartedAt: apt.consultStartedAt || nowLabel,
          ...(claimingDeptReferral
            ? { doctorId: effectiveDoctorId, doctorName: effectiveDoctorName }
            : {}),
        });
        await loadAppointments();
      }
      onStartConsultation(pat, {
        ...apt,
        status: 'in-consultation',
        consultStartedAt: apt.consultStartedAt || nowLabel,
        ...(claimingDeptReferral
          ? { doctorId: effectiveDoctorId, doctorName: effectiveDoctorName }
          : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start consultation.');
    } finally {
      setBusyId(null);
    }
  };

  const handleInspectLinkedRx = async (apt: AppointmentRecord) => {
    if (!apt.prescriptionId || effectiveRole === 'receptionist') return;
    setBusyId(apt.id);
    setError(null);
    try {
      const [rx, pat] = await Promise.all([
        fetchPrescriptionById(effectiveRole, apt.prescriptionId),
        fetchPatientById(apt.patientId),
      ]);
      if (!rx) {
        setError('Linked prescription record was not found.');
        return;
      }
      if (
        rx.status === 'draft' &&
        onResumePrescription &&
        (isAdminRole(effectiveRole) || rx.doctorId === user.uid)
      ) {
        onResumePrescription(rx);
      } else if (onPrintPrescription) {
        onPrintPrescription(rx, pat);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open linked prescription.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    setError(null);
    try {
      await deleteAppointment(actor, apt);
      setConfirmDeleteId(null);
      await loadAppointments();
      notify(`Deleted appointment ${apt.tokenNumber}.`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete appointment.');
    } finally {
      setBusyId(null);
    }
  };

  const avgConsultMins = clinicSettings.avgConsultationMinutes ?? 15;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Appointments &amp; Live Consultation Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {effectiveRole === 'doctor'
              ? 'Manage your live room status, emergency triage, wait times, patient check-ins, and appointment calendar.'
              : 'Book appointments, register walk-ins, prioritise emergencies, manage waiting lists, and track live consultation status.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setWalkInMode('emergency')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Siren className="w-3.5 h-3.5" />
            Emergency
          </button>
          <button
            type="button"
            onClick={() => setWalkInMode('walkin')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Walk-In
          </button>
          <button
            type="button"
            onClick={() => setScheduleConfigOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarOff className="w-3.5 h-3.5" />
            Leaves &amp; Limits
          </button>
          <button
            type="button"
            onClick={() => void loadAppointments()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onBookAppointment()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Book Appointment
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {referralBanner && (
        <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl text-sm text-indigo-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-indigo-700 shrink-0" />
            <span>{referralBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setReferralBanner(null)}
            className="text-indigo-500 hover:text-indigo-800 p-1"
            aria-label="Dismiss referral notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Live Consultation Status Strip (Per-Doctor Room Status & Daily Capacity) */}
      {liveDoctorStatusCards.length > 0 && (
        <section aria-label="Live consultation room status" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Live Consultation Status · <span className="font-mono">{liveStatusDate}</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Avg consult ~{avgConsultMins}m
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {liveDoctorStatusCards.map((card) => (
              <div
                key={card.doctor.uid}
                className={`bg-white border rounded-xl p-4 space-y-2.5 ${
                  card.conflict
                    ? 'border-amber-200 bg-amber-50/30'
                    : card.nowServing
                      ? 'border-teal-600/40'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {card.doctor.displayName}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {card.doctor.department || card.doctor.specialization || 'General Medicine'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {card.conflict ? (
                      <span className="text-xs font-semibold text-amber-800">
                        {card.conflict.blockType === 'clinic-holiday' ? 'Holiday' : 'On Leave'}
                      </span>
                    ) : card.nowServing ? (
                      <span className="text-xs font-semibold text-teal-700">In Consultation</span>
                    ) : (
                      <span className="text-xs font-medium text-slate-500">Room Ready</span>
                    )}
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                      {card.cap.bookedCount}/{card.cap.limit} cap
                    </div>
                  </div>
                </div>

                {card.conflict ? (
                  <div className="text-xs text-amber-900 truncate">{card.conflict.title}</div>
                ) : card.nowServing ? (
                  <div className="px-3 py-2 bg-teal-50/70 border border-teal-200/70 rounded-lg text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-teal-900 tabular-nums">
                        Now: {card.nowServing.tokenNumber}
                      </span>
                      {card.nowServing.consultStartedAt && (
                        <span className="font-mono text-[11px] text-teal-700 tabular-nums">
                          Since {card.nowServing.consultStartedAt}
                        </span>
                      )}
                    </div>
                    <div className="font-medium text-slate-900 truncate mt-0.5">
                      {card.nowServing.patientName}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">
                    No active consultation right now.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100 font-mono tabular-nums">
                  <span>
                    {card.waitingCount} waiting
                    {card.emergencyWaiting > 0 && (
                      <span className="text-red-700 font-semibold">
                        {' '}
                        · {card.emergencyWaiting} EMG
                      </span>
                    )}
                    {card.waitlistedCount > 0 && (
                      <span className="text-purple-700"> · {card.waitlistedCount} WL</span>
                    )}
                  </span>
                  <span className="text-slate-500">
                    Next wait: {card.estNextWait <= 0 ? 'Immediate' : `~${card.estNextWait}m`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Summary KPIs (Click any card to filter the queue) */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3.5" aria-label="Queue status summary">
        {(
          [
            {
              filterId: 'all' as const,
              label: activeDateString ? `Active (${activeDateString})` : 'All Active',
              value: stats.total,
              hint:
                stats.emergencies > 0
                  ? `${stats.emergencies} active emergency`
                  : dateMode === 'today'
                    ? 'Today’s schedule'
                    : 'Selected dates',
              highlight: stats.emergencies > 0 ? 'text-red-700 font-semibold' : 'text-slate-500',
            },
            {
              filterId: 'waiting' as const,
              label: 'Waiting / Checked-In',
              value: stats.waiting,
              hint: 'Scheduled or arrived',
              highlight: 'text-slate-500',
            },
            {
              filterId: 'in-consultation' as const,
              label: 'In Consultation',
              value: stats.inConsult,
              hint: 'Currently with doctor',
              highlight: 'text-slate-500',
            },
            {
              filterId: 'waitlisted' as const,
              label: 'Waiting List',
              value: stats.waitlisted,
              hint: 'Overflow / standby queue',
              highlight: stats.waitlisted > 0 ? 'text-purple-700 font-medium' : 'text-slate-500',
            },
            {
              filterId: 'completed' as const,
              label: 'Completed',
              value: stats.completed,
              hint: 'Checked out / done',
              highlight: 'text-slate-500',
            },
          ] as const
        ).map((kpi) => {
          const isSelected = statusFilter === kpi.filterId;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => {
                if (viewMode === 'calendar') setViewMode('table');
                setStatusFilter((prev) =>
                  prev === kpi.filterId && kpi.filterId !== 'all' ? 'all' : kpi.filterId,
                );
              }}
              className={`interactive-card text-left rounded-xl p-4 border ${
                isSelected
                  ? 'bg-teal-50/60 border-teal-600/60'
                  : 'bg-white border-slate-200 hover:border-teal-600/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 truncate">{kpi.label}</span>
                {isSelected && kpi.filterId !== 'all' && (
                  <span className="text-[11px] font-medium text-teal-700 shrink-0">Filtered</span>
                )}
              </div>
              <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {loading ? '—' : kpi.value}
              </div>
              <div className={`mt-1 text-xs ${kpi.highlight}`}>{kpi.hint}</div>
            </button>
          );
        })}
      </section>

      {/* Filters & Main Workspace Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          {/* Date & Role Scope Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {viewMode !== 'calendar' && (
                <>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'today', label: 'Today' },
                        { id: 'tomorrow', label: 'Tomorrow' },
                        { id: 'all', label: 'All Dates' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDateMode(opt.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                          dateMode === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={dateMode === 'custom' ? customDate : activeDateString || today}
                      onChange={(e) => {
                        if (e.target.value) {
                          setCustomDate(e.target.value);
                          setDateMode('custom');
                        }
                      }}
                      aria-label="Filter appointments by date"
                      className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                    />
                  </div>
                </>
              )}

              {/* 3-Way View Switcher: Table | Queue Board | Calendar */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    viewMode === 'table'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  Table
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('board')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    viewMode === 'board'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Queue Board
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    viewMode === 'calendar'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  Calendar
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {availableDepartments.length > 0 && (
                <select
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  aria-label="Filter appointments by department"
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">All Departments</option>
                  {availableDepartments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              )}

              {viewMode !== 'calendar' && (
                <button
                  type="button"
                  onClick={() => setReferralsOnly((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    referralsOnly
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Referrals{stats.referrals > 0 ? ` (${stats.referrals})` : ''}
                </button>
              )}

              {effectiveRole === 'doctor' ? (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setDoctorScope('mine')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      doctorScope === 'mine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    My Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => setDoctorScope('all')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      doctorScope === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    All Clinic Doctors
                  </button>
                </div>
              ) : (
                <select
                  value={doctorFilter}
                  onChange={(e) => setDoctorFilter(e.target.value)}
                  aria-label="Filter appointments by doctor"
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">All Physicians</option>
                  {allDoctors.map((d) => (
                    <option key={d.uid} value={d.uid}>
                      {d.displayName}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Search & Status Filter Row */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search token, patient name, UHID, mobile, reason..."
                aria-label="Search appointments"
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400"
              />
            </div>

            {viewMode === 'table' && (
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'scheduled', label: 'Scheduled' },
                    { id: 'checked-in', label: 'Checked-In' },
                    { id: 'in-consultation', label: 'In Consult' },
                    { id: 'waitlisted', label: 'Waitlist' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'cancelled', label: 'Cancelled' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStatusFilter(st.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                      statusFilter === st.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Workspace Body */}
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : viewMode === 'calendar' ? (
          <AppointmentCalendarView
            appointments={calendarAppointments}
            scheduleBlocks={scheduleBlocks}
            doctors={allDoctors}
            selectedDoctorId={
              effectiveRole === 'doctor' && doctorScope === 'mine'
                ? effectiveDoctorId
                : doctorFilter
            }
            selectedDate={calendarDate}
            onSelectDate={setCalendarDate}
            onBookSlot={(dateIso, slot) =>
              setCalendarBookingPrefill({ date: dateIso, timeSlot: slot })
            }
            onSelectAppointment={(apt) => {
              if (effectiveRole === 'doctor') {
                onOpenPatientHistory(apt.patientId);
              } else {
                onEditAppointment(apt);
              }
            }}
          />
        ) : filteredAppointments.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">
              {dateMode === 'today'
                ? 'No appointments scheduled for today matching your filters.'
                : 'No appointments found for the selected date and filters.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onBookAppointment()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Book Appointment
              </button>
              <button
                type="button"
                onClick={() => setWalkInMode('walkin')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Register Walk-In
              </button>
              {dateMode !== 'all' && (
                <button
                  type="button"
                  onClick={() => setDateMode('all')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Show All Dates
                </button>
              )}
            </div>
          </div>
        ) : viewMode === 'board' ? (
          <div className="p-4 sm:p-5 bg-slate-50/50">
            <div
              className={`grid grid-cols-1 md:grid-cols-2 ${
                stats.waitlisted > 0 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
              } gap-3.5 items-start`}
            >
              {(
                [
                  ...(stats.waitlisted > 0
                    ? [
                        {
                          status: 'waitlisted' as const,
                          title: 'Waiting List',
                          accent: 'text-purple-700',
                        },
                      ]
                    : []),
                  { status: 'scheduled' as const, title: 'Scheduled', accent: 'text-sky-700' },
                  {
                    status: 'checked-in' as const,
                    title: 'Checked-In · Waiting',
                    accent: 'text-amber-700',
                  },
                  {
                    status: 'in-consultation' as const,
                    title: 'In Consultation',
                    accent: 'text-teal-700',
                  },
                  { status: 'completed' as const, title: 'Completed', accent: 'text-emerald-700' },
                ] as const
              ).map((lane) => {
                const laneItems = filteredAppointments.filter((a) => a.status === lane.status);
                return (
                  <div
                    key={lane.status}
                    className="bg-slate-100/70 border border-slate-200/80 rounded-xl p-3 space-y-2.5 min-h-[220px]"
                  >
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-200/80">
                      <span className={`text-xs font-semibold ${lane.accent}`}>{lane.title}</span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {laneItems.length}
                      </span>
                    </div>

                    {laneItems.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">
                        No patients in this stage
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <AnimatePresence initial={false}>
                          {laneItems.map((apt) => {
                            const isBusy = busyId === apt.id;
                            const isEmg = apt.priority === 'emergency';
                            const estWait = computeEstimatedWaitMinutes(
                              appointments,
                              apt,
                              avgConsultMins,
                            );
                            const showWait =
                              apt.status === 'scheduled' ||
                              apt.status === 'checked-in' ||
                              apt.status === 'waitlisted';

                            return (
                              <motion.div
                                key={apt.id}
                                layout
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.97 }}
                                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                                className={`interactive-card rounded-lg p-3 space-y-2 border ${
                                  isEmg
                                    ? 'bg-red-50/70 border-red-200'
                                    : 'bg-white border-slate-200'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 tabular-nums">
                                      <span
                                        className={
                                          isEmg
                                            ? 'font-bold text-red-700'
                                            : 'font-semibold text-slate-900'
                                        }
                                      >
                                        {apt.tokenNumber}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{apt.timeSlot || 'Walk-in'}</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => onOpenPatientHistory(apt.patientId)}
                                      className="mt-0.5 text-sm font-semibold text-slate-900 hover:text-teal-700 text-left truncate block w-full"
                                    >
                                      {apt.patientName}
                                    </button>
                                    <div className="text-[11px] font-mono text-slate-500">
                                      {apt.patientUhid}
                                      {showWait && (
                                        <span
                                          className={
                                            isEmg
                                              ? ' text-red-700 font-semibold'
                                              : ' text-slate-600'
                                          }
                                        >
                                          {' '}
                                          · {formatWaitLabel(estWait, apt.priority)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[11px] font-medium shrink-0 ${
                                      isEmg
                                        ? 'text-red-700 font-bold'
                                        : apt.visitType === 'Referral'
                                          ? 'text-indigo-700 font-semibold'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {isEmg ? 'EMERGENCY' : apt.visitType}
                                  </span>
                                </div>

                                <div className="text-xs text-slate-600 space-y-0.5">
                                  <div className="truncate font-medium text-slate-700">
                                    {apt.doctorName || 'Unassigned'}
                                    {apt.department ? ` · ${apt.department}` : ''}
                                  </div>
                                  {(apt.checkedInAt || apt.checkedOutAt) && (
                                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                      {apt.checkedInAt ? `In ${apt.checkedInAt}` : ''}
                                      {apt.checkedInAt && apt.checkedOutAt ? ' · ' : ''}
                                      {apt.checkedOutAt ? `Out ${apt.checkedOutAt}` : ''}
                                    </div>
                                  )}
                                  {apt.billNumber && (
                                    <div className="text-[11px] font-mono text-emerald-700">
                                      Bill: {apt.billNumber}
                                    </div>
                                  )}
                                  {apt.reason && (
                                    <div className="text-[11px] text-slate-500 line-clamp-2">
                                      {apt.reason}
                                    </div>
                                  )}
                                </div>

                                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {apt.status === 'waitlisted' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handlePromoteWaitlist(apt)}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-purple-800 bg-purple-50 border border-purple-200 hover:bg-purple-100 rounded"
                                      >
                                        <ArrowUpCircle className="w-3 h-3" />
                                        Promote
                                      </button>
                                    )}
                                    {apt.status === 'scheduled' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleStatusChange(apt, 'checked-in')}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded"
                                      >
                                        <UserCheck className="w-3 h-3" />
                                        Check In
                                      </button>
                                    )}
                                    {effectiveRole !== 'receptionist' && !apt.prescriptionId && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleStartConsultClick(apt)}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 rounded"
                                      >
                                        <Stethoscope className="w-3 h-3" />
                                        {apt.status === 'in-consultation' ? 'Write Rx' : 'Consult'}
                                      </button>
                                    )}
                                    {apt.status === 'in-consultation' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleCheckOut(apt)}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded"
                                      >
                                        <LogOut className="w-3 h-3" />
                                        Check Out
                                      </button>
                                    )}
                                    {effectiveRole !== 'receptionist' && apt.prescriptionId && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleInspectLinkedRx(apt)}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded"
                                      >
                                        <Printer className="w-3 h-3" />
                                        {apt.rxNumber || 'Open Rx'}
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    {showWait && !isEmg && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleEscalateEmergency(apt)}
                                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                                        title="Escalate to Emergency Priority"
                                        aria-label="Escalate to Emergency"
                                      >
                                        <Siren className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {effectiveRole !== 'receptionist' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setReferringAppointment(apt)}
                                        className="p-1 text-indigo-600 hover:bg-indigo-50 rounded"
                                        title="Refer to another doctor or department"
                                        aria-label="Refer patient"
                                      >
                                        <Share2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </motion.div>
                            );
                          })}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Token / Slot</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Physician &amp; Dept</th>
                  <th className="py-2.5 px-4">Visit &amp; Priority</th>
                  <th className="py-2.5 px-4">Status / Wait / Check-In</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAppointments.map((apt) => {
                  const meta = STATUS_META[apt.status];
                  const isBusy = busyId === apt.id;
                  const isEmg = apt.priority === 'emergency';
                  const isUrgent = apt.priority === 'urgent';
                  const isTerminal = apt.status === 'completed' || apt.status === 'cancelled';
                  const showWait =
                    apt.status === 'scheduled' ||
                    apt.status === 'checked-in' ||
                    apt.status === 'waitlisted';
                  const estWait = showWait
                    ? computeEstimatedWaitMinutes(appointments, apt, avgConsultMins)
                    : 0;

                  return (
                    <tr
                      key={apt.id}
                      className={isEmg && !isTerminal ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50/60'}
                    >
                      <td className="py-3 px-5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                          <span className={isEmg ? 'font-bold text-red-700' : 'font-semibold text-slate-900'}>
                            {apt.tokenNumber}
                          </span>
                          {apt.recurrenceRule && apt.recurrenceRule !== 'none' && (
                            <span className="font-sans text-[11px] text-slate-500">
                              · {RECURRENCE_LABELS[apt.recurrenceRule]}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {apt.timeSlot || 'Walk-in'}
                          {dateMode === 'all' && <span>· {apt.appointmentDate}</span>}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenPatientHistory(apt.patientId)}
                          className="font-medium text-slate-900 hover:text-teal-700 text-left"
                        >
                          {apt.patientName}
                        </button>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {apt.patientUhid}
                          {apt.patientMobile ? ` · ${maskMobileNumber(apt.patientMobile)}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800">
                          {apt.doctorName || 'Unassigned'}
                        </div>
                        {apt.department && (
                          <div className="text-[11px] text-slate-500">{apt.department}</div>
                        )}
                        {apt.doctorId.startsWith('dept_') && (
                          <div className="text-[11px] font-medium text-indigo-600">
                            Department Queue
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-800">
                          {isEmg && (
                            <span className="font-bold text-red-700">EMERGENCY · </span>
                          )}
                          {isUrgent && (
                            <span className="font-semibold text-amber-700">URGENT · </span>
                          )}
                          <span
                            className={
                              apt.visitType === 'Referral'
                                ? 'text-indigo-700 font-semibold'
                                : 'text-slate-800'
                            }
                          >
                            {apt.visitType}
                          </span>
                          {apt.visitType === 'Referral' && apt.referredByName && (
                            <span className="font-normal text-indigo-600">
                              {' '}
                              · Ref by {apt.referredByName}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[240px]">
                          {apt.reason || 'Routine appointment'}
                        </div>
                        {apt.confirmationStatus === 'confirmed' && (
                          <div className="text-[11px] text-emerald-700 mt-0.5 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Confirmed
                            {apt.confirmedAt && (
                              <span className="font-mono text-slate-400"> · {apt.confirmedAt}</span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className={`text-xs font-medium ${meta.cls}`}>{meta.label}</div>
                        {showWait && (
                          <div
                            className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                              isEmg ? 'text-red-700 font-semibold' : 'text-slate-500'
                            }`}
                          >
                            Est. wait: {formatWaitLabel(estWait, apt.priority)}
                          </div>
                        )}
                        {(apt.checkedInAt || apt.checkedOutAt) && (
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                            {apt.checkedInAt ? `In ${apt.checkedInAt}` : ''}
                            {apt.checkedInAt && apt.checkedOutAt ? ' · ' : ''}
                            {apt.checkedOutAt ? `Out ${apt.checkedOutAt}` : ''}
                          </div>
                        )}
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono">
                          {apt.rxNumber && <span className="text-slate-500">Rx: {apt.rxNumber}</span>}
                          {apt.billNumber && (
                            <span className="text-emerald-700">Bill: {apt.billNumber}</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {/* Waitlist Promote */}
                          {apt.status === 'waitlisted' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handlePromoteWaitlist(apt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-purple-800 bg-purple-50 border border-purple-200 hover:bg-purple-100 rounded-md"
                            >
                              <ArrowUpCircle className="w-3.5 h-3.5" />
                              Promote
                            </button>
                          )}

                          {/* Escalate to Emergency */}
                          {showWait && !isEmg && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleEscalateEmergency(apt)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                              title="Prioritise as Emergency"
                            >
                              <Siren className="w-3.5 h-3.5" />
                              Escalate
                            </button>
                          )}

                          {/* Check-In button for Scheduled */}
                          {apt.status === 'scheduled' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleStatusChange(apt, 'checked-in')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Check In
                            </button>
                          )}

                          {/* Doctor / Admin: Previous History & Quick Refer */}
                          {effectiveRole !== 'receptionist' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onOpenPatientHistory(apt.patientId)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                              title="View patient's previous history"
                            >
                              <History className="w-3.5 h-3.5 text-slate-500" />
                              History
                            </button>
                          )}

                          {effectiveRole !== 'receptionist' && apt.status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setReferringAppointment(apt)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md"
                              title="Refer patient to another doctor or department queue"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              Refer
                            </button>
                          )}

                          {/* Doctor / Admin: Start Consultation / Write Rx OR Open Linked Rx */}
                          {effectiveRole !== 'receptionist' &&
                            !apt.prescriptionId &&
                            apt.status !== 'cancelled' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleStartConsultClick(apt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
                              >
                                <Stethoscope className="w-3.5 h-3.5" />
                                {apt.status === 'in-consultation' ? 'Write Rx' : 'Consult'}
                              </button>
                            )}

                          {effectiveRole !== 'receptionist' && apt.prescriptionId && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleInspectLinkedRx(apt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                            >
                              {apt.status === 'completed' ? (
                                <>
                                  <Printer className="w-3.5 h-3.5" />
                                  View Rx
                                </>
                              ) : (
                                <>
                                  <ClipboardList className="w-3.5 h-3.5" />
                                  Open Rx
                                </>
                              )}
                            </button>
                          )}

                          {/* Check Out + Auto-Invoice */}
                          {(apt.status === 'in-consultation' ||
                            (apt.status === 'completed' && !apt.checkedOutAt)) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleCheckOut(apt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                              title="Check out patient and auto-generate invoice"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              Check Out
                            </button>
                          )}

                          {/* One-click Invoice if completed & no bill linked yet */}
                          {(effectiveRole === 'admin' || effectiveRole === 'receptionist') &&
                            apt.status === 'completed' &&
                            !apt.billId && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleGenerateInvoiceOnly(apt)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-md"
                                title="Generate invoice for this visit"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                Invoice
                              </button>
                            )}

                          {/* Copy Confirmation Text */}
                          {apt.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => void handleCopyConfirmation(apt)}
                              className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-slate-100 rounded-md"
                              title="Copy confirmation message for WhatsApp / SMS"
                              aria-label="Copy confirmation"
                            >
                              {copiedConfirmId === apt.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {/* Edit / Reschedule */}
                          {(effectiveRole === 'admin' ||
                            (effectiveRole === 'receptionist' && !isTerminal)) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onEditAppointment(apt)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                              title="Edit / Reschedule appointment"
                              aria-label="Edit appointment"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Cancel active appointment */}
                          {(effectiveRole === 'admin' || effectiveRole === 'receptionist') &&
                            !isTerminal && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleStatusChange(apt, 'cancelled')}
                                className="text-xs font-medium text-slate-500 hover:text-red-700 px-1.5 py-1"
                              >
                                Cancel
                              </button>
                            )}

                          {/* Admin Delete */}
                          {effectiveRole === 'admin' &&
                            (confirmDeleteId === apt.id ? (
                              <span className="inline-flex items-center gap-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(apt)}
                                  className="px-2 py-1 text-white bg-red-600 hover:bg-red-700 rounded text-[11px] font-medium"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 text-slate-600 hover:text-slate-900 text-[11px]"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(apt.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                                title="Delete appointment"
                                aria-label="Delete appointment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Referral Modal */}
      <QuickReferralModal
        sourceAppointment={referringAppointment}
        existingAppointments={appointments}
        onClose={() => setReferringAppointment(null)}
        onReferred={(msg) => {
          setReferralBanner(msg);
          void loadAppointments();
        }}
      />

      {/* Walk-In Registration & Emergency Booking Modal */}
      <WalkInRegistrationModal
        open={walkInMode !== null}
        mode={walkInMode || 'walkin'}
        existingAppointments={appointments}
        scheduleBlocks={scheduleBlocks}
        onClose={() => setWalkInMode(null)}
        onRegistered={(apt) => {
          notify(
            apt.priority === 'emergency'
              ? `EMERGENCY token ${apt.tokenNumber} issued for ${apt.patientName} — prioritized at top of queue.`
              : apt.status === 'waitlisted'
                ? `Registered ${apt.patientName} (${apt.patientUhid}) and placed on Waiting List (${apt.tokenNumber}).`
                : `Walk-in ${apt.patientName} (${apt.patientUhid}) checked in with token ${apt.tokenNumber}.`,
          );
          void loadAppointments();
        }}
      />

      {/* Leaves, Clinic Holidays & Daily Limits Modal */}
      <ScheduleConfigModal
        open={scheduleConfigOpen}
        onClose={() => setScheduleConfigOpen(false)}
        scheduleBlocks={scheduleBlocks}
        doctors={allDoctors}
        appointments={appointments}
        clinicSettings={clinicSettings}
        effectiveRole={effectiveRole}
        actor={actor}
        onChanged={() => {
          notify('Schedule configuration updated.');
          void loadAppointments();
        }}
      />

      {/* Calendar Click-to-Book Prefilled Modal */}
      <AppointmentFormModal
        open={calendarBookingPrefill !== null}
        editingAppointment={null}
        initialDate={calendarBookingPrefill?.date}
        initialTimeSlot={calendarBookingPrefill?.timeSlot}
        onClose={() => setCalendarBookingPrefill(null)}
        onSaved={() => {
          setCalendarBookingPrefill(null);
          void loadAppointments();
        }}
      />
    </div>
  );
}
