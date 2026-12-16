import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  FilePenLine,
  History,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Share2,
  Stethoscope,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { useToast } from '../ui/ToastProvider';
import {
  computeEstimatedWaitMinutes,
  fetchAppointments,
  fetchPatientById,
  fetchPatients,
  fetchPrescriptions,
  formatCurrentTimeLabel,
  getPriorityRank,
  updateAppointment,
} from '../../lib/clinicService';
import {
  getTodayIsoDate,
  type AppointmentRecord,
  type NavSection,
  type PatientRecord,
  type PrescriptionRecord,
} from '../../types/clinic';

interface DoctorDashboardProps {
  onNavigate: (section: NavSection) => void;
  onNewPrescription: (patient?: PatientRecord, appointment?: AppointmentRecord | null) => void;
  onResumeDraft: (draft: PrescriptionRecord) => void;
  onPrintPrescription: (prescription: PrescriptionRecord) => void;
  onRegisterPatient: () => void;
  onBookAppointment: () => void;
  onOpenPatientProfile: (patient: PatientRecord) => void;
  onOpenPatientHistoryById: (patientId: string) => void;
  refreshKey: number;
}

export function DoctorDashboard({
  onNavigate,
  onNewPrescription,
  onResumeDraft,
  onPrintPrescription,
  onRegisterPatient,
  onBookAppointment,
  onOpenPatientProfile,
  onOpenPatientHistoryById,
  refreshKey,
}: DoctorDashboardProps) {
  const { user, effectiveDoctorId, effectiveDoctorName, allDoctors, staffProfile, clinicSettings } = useAuth();
  const { notify } = useToast();
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [queueFilter, setQueueFilter] = useState<'all' | 'waiting' | 'referrals' | 'completed'>('all');
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeDoctorProfile =
    allDoctors.find((d) => d.uid === effectiveDoctorId) ||
    (effectiveDoctorId === user.uid ? staffProfile : null);
  const effectiveDoctorDepartment = activeDoctorProfile?.department || '';
  const effectiveDoctorSpecialization = activeDoctorProfile?.specialization || '';

  const loadDoctorData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [patList, rxList, aptList] = await Promise.all([
        fetchPatients('doctor', effectiveDoctorId),
        fetchPrescriptions('doctor', effectiveDoctorId),
        fetchAppointments('doctor', {
          doctorId: effectiveDoctorId,
          doctorName: effectiveDoctorName,
          doctorDepartment: effectiveDoctorDepartment,
          doctorSpecialization: effectiveDoctorSpecialization,
        }),
      ]);
      setPatients(patList);
      setPrescriptions(rxList);
      setAppointments(aptList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load authorized clinical records.');
    } finally {
      setLoading(false);
    }
  }, [effectiveDoctorId, effectiveDoctorName, effectiveDoctorDepartment, effectiveDoctorSpecialization]);

  useEffect(() => {
    void loadDoctorData();
  }, [loadDoctorData, refreshKey]);

  const today = getTodayIsoDate();
  const todaysAppointments = appointments
    .filter((a) => a.appointmentDate === today && a.status !== 'cancelled')
    .sort((a, b) => {
      const pr = getPriorityRank(a.priority) - getPriorityRank(b.priority);
      if (pr !== 0) return pr;
      return a.tokenNumber.localeCompare(b.tokenNumber);
    });
  const filteredTodaysAppointments = todaysAppointments.filter((a) => {
    if (queueFilter === 'waiting') {
      return a.status === 'scheduled' || a.status === 'checked-in';
    }
    if (queueFilter === 'referrals') {
      return a.visitType === 'Referral';
    }
    if (queueFilter === 'completed') {
      return a.status === 'completed';
    }
    return true;
  });
  const todaysReferralsCount = todaysAppointments.filter((a) => a.visitType === 'Referral').length;
  const incomingReferrals = appointments
    .filter(
      (a) =>
        a.visitType === 'Referral' &&
        a.status !== 'completed' &&
        a.status !== 'cancelled',
    )
    .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));
  const upcomingAppointmentsCount = appointments.filter(
    (a) => a.appointmentDate > today && a.status !== 'cancelled' && a.status !== 'completed',
  ).length;
  const todaysPrescriptions = prescriptions.filter((rx) => rx.visitDate === today);
  const pendingDrafts = prescriptions.filter((rx) => rx.status === 'draft');
  const upcomingFollowUps = prescriptions
    .filter((rx) => rx.followUpDate && rx.followUpDate >= today)
    .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate))
    .slice(0, 6);

  const recentPatients = [...patients]
    .sort((a, b) => b.lastVisitDate.localeCompare(a.lastVisitDate))
    .slice(0, 6);
  const recentPrescriptions = prescriptions.slice(0, 6);

  const handleQuickCheckIn = async (apt: AppointmentRecord) => {
    setCheckingInId(apt.id);
    try {
      await updateAppointment(
        {
          uid: user.uid,
          name: staffProfile?.displayName || effectiveDoctorName,
          role: 'doctor',
        },
        apt,
        { status: 'checked-in', checkedInAt: apt.checkedInAt || formatCurrentTimeLabel() },
      );
      await loadDoctorData();
      notify(`${apt.patientName} (${apt.tokenNumber}) checked in.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check in patient.');
    } finally {
      setCheckingInId(null);
    }
  };

  const handleConsultAppointment = async (apt: AppointmentRecord) => {
    const known = patients.find((p) => p.id === apt.patientId);
    if (known) {
      onNewPrescription(known, apt);
      return;
    }
    const fetched = await fetchPatientById(apt.patientId);
    if (fetched) {
      onNewPrescription(fetched, apt);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Clinical Workspace — {effectiveDoctorName}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {[effectiveDoctorDepartment, effectiveDoctorSpecialization].filter(Boolean).length > 0
              ? `Department / Specialty: ${[effectiveDoctorDepartment, effectiveDoctorSpecialization].filter(Boolean).join(' · ')} — includes your direct appointments and department referrals.`
              : 'Metrics and records are scoped to your appointments, referrals, and prescriptions.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDoctorData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {/* Quick Actions Bar */}
      <section aria-label="Doctor quick actions" className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => onNewPrescription()}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Prescription
        </button>
        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <CalendarDays className="w-4 h-4 text-teal-700" />
          Appointment Queue ({todaysAppointments.length})
        </button>
        <button
          type="button"
          onClick={onBookAppointment}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 text-slate-500" />
          Book Appointment
        </button>
        <button
          type="button"
          onClick={onRegisterPatient}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4 text-slate-500" />
          Register Patient
        </button>
        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-4 h-4 text-slate-500" />
          Search Patient
        </button>
        {pendingDrafts.length > 0 && (
          <button
            type="button"
            onClick={() => onResumeDraft(pendingDrafts[0])}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FilePenLine className="w-4 h-4" />
            Resume Draft ({pendingDrafts.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('prescriptions')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ClipboardList className="w-4 h-4 text-slate-500" />
          View Prescription History
        </button>
      </section>

      {/* Doctor Scoped KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="h-3.5 w-28 bg-slate-100 rounded animate-pulse" />
                <div className="h-7 w-14 bg-slate-200 rounded animate-pulse" />
              </div>
            ))
          : [
              {
                label: "Today's Appointments",
                value: todaysAppointments.length,
                hint: `${todaysAppointments.filter((a) => a.status === 'completed').length} completed today`,
                onClick: () => onNavigate('appointments'),
              },
              {
                label: "Today's Prescriptions",
                value: todaysPrescriptions.length,
                hint: `${prescriptions.length} total authored`,
                onClick: () => onNavigate('prescriptions'),
              },
              {
                label: 'Pending Drafts',
                value: pendingDrafts.length,
                hint: pendingDrafts.length > 0 ? 'Click to resume draft' : 'All scripts finalized',
                onClick: () =>
                  pendingDrafts.length > 0
                    ? onResumeDraft(pendingDrafts[0])
                    : onNavigate('prescriptions'),
              },
              {
                label: 'Upcoming Follow-ups',
                value: upcomingFollowUps.length,
                hint: `From ${today} onward`,
                onClick: () => onNavigate('prescriptions'),
              },
            ].map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={kpi.onClick}
                className="group interactive-card text-left bg-white border border-slate-200 hover:border-teal-600/50 rounded-xl p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-teal-700 transition-colors shrink-0" />
                </div>
                <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {kpi.value}
                </div>
                <div className="mt-1 text-xs text-slate-500">{kpi.hint}</div>
              </button>
            ))}
      </section>

      {/* Incoming Referrals Queue (All Active Dates — Direct & Department Queue) */}
      {!loading && incomingReferrals.length > 0 && (
        <section className="bg-white border border-indigo-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-indigo-100 bg-indigo-50/50 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Share2 className="w-4 h-4 text-indigo-700 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Incoming Referrals ({incomingReferrals.length})
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Patients referred to you or your department queue across today and upcoming dates.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-medium text-indigo-700 hover:text-indigo-900 whitespace-nowrap"
            >
              Open Queue
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Token &amp; Date</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Referred By &amp; Dept</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incomingReferrals.slice(0, 8).map((apt) => (
                  <tr key={apt.id} className="hover:bg-indigo-50/30">
                    <td className="py-2.5 px-6 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-indigo-800 tabular-nums">
                        {apt.tokenNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {apt.appointmentDate === today ? 'Today' : apt.appointmentDate}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenPatientHistoryById(apt.patientId)}
                        className="font-medium text-slate-900 hover:text-teal-700 text-left"
                      >
                        {apt.patientName}
                      </button>
                      <div className="text-xs font-mono text-slate-500">{apt.patientUhid}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-xs font-medium text-slate-800">
                        {apt.referredByName ? `Referred by ${apt.referredByName}` : 'Department Referral'}
                        {apt.department ? ` · ${apt.department}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[260px]">
                        {apt.reason || 'Specialist evaluation requested'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium capitalize text-indigo-700">
                      {apt.status.replace('-', ' ')}
                    </td>
                    <td className="py-2.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenPatientHistoryById(apt.patientId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          <History className="w-3.5 h-3.5 text-slate-500" />
                          Prev History
                        </button>
                        {!apt.prescriptionId && (
                          <button
                            type="button"
                            onClick={() => void handleConsultAppointment(apt)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-md"
                          >
                            <Stethoscope className="w-3.5 h-3.5" />
                            Consult &amp; Rx
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Today's Appointment-Wise Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Today&apos;s Appointment Queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect any patient&apos;s previous clinical history or start their appointment consultation directly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: `All (${todaysAppointments.length})` },
                  { id: 'waiting', label: 'Waiting' },
                  {
                    id: 'referrals',
                    label: `Referrals${todaysReferralsCount > 0 ? ` (${todaysReferralsCount})` : ''}`,
                  },
                  { id: 'completed', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    queueFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Full Appointment Schedule
            </button>
          </div>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredTodaysAppointments.length === 0 ? (
          <div className="p-8 text-center space-y-2.5">
            <p className="text-sm text-slate-500">
              {queueFilter === 'all' ? (
                <>
                  No appointments booked in your queue for today ({today}).
                  {upcomingAppointmentsCount > 0 && (
                    <span className="text-slate-700 font-medium">
                      {' '}
                      You have {upcomingAppointmentsCount} upcoming appointment
                      {upcomingAppointmentsCount === 1 ? '' : 's'} scheduled on later dates.
                    </span>
                  )}
                </>
              ) : (
                `No ${queueFilter} appointments in today's queue.`
              )}
            </p>
            <div className="flex items-center justify-center gap-2.5">
              {queueFilter !== 'all' ? (
                <button
                  type="button"
                  onClick={() => setQueueFilter('all')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Show All Today
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onBookAppointment}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Book Appointment
                  </button>
                  {upcomingAppointmentsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onNavigate('appointments')}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                    >
                      View Full Schedule
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Token &amp; Slot</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Visit Type &amp; Reason</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTodaysAppointments.slice(0, 8).map((apt) => {
                  const isEmg = apt.priority === 'emergency';
                  const estWait =
                    apt.status === 'scheduled' ||
                    apt.status === 'checked-in' ||
                    apt.status === 'waitlisted'
                      ? computeEstimatedWaitMinutes(
                          todaysAppointments,
                          apt,
                          clinicSettings.avgConsultationMinutes ?? 15,
                        )
                      : 0;
                  return (
                  <tr key={apt.id} className={isEmg && apt.status !== 'completed' ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50/60'}>
                    <td className="py-2.5 px-6 whitespace-nowrap">
                      <div className={`font-mono text-xs tabular-nums ${isEmg ? 'font-bold text-red-700' : 'font-semibold text-slate-900'}`}>
                        {apt.tokenNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{apt.timeSlot}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenPatientHistoryById(apt.patientId)}
                        className="font-medium text-slate-900 hover:text-teal-700 text-left"
                      >
                        {apt.patientName}
                      </button>
                      <div className="text-xs font-mono text-slate-500">{apt.patientUhid}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div
                        className={`text-xs font-medium ${
                          apt.visitType === 'Referral' ? 'text-indigo-700 font-semibold' : 'text-slate-800'
                        }`}
                      >
                        {isEmg && <span className="font-bold text-red-700">EMERGENCY · </span>}
                        {apt.visitType}
                        {apt.visitType === 'Referral' && apt.referredByName && (
                          <span className="font-normal text-indigo-600">
                            {' '}
                            · by {apt.referredByName}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[220px]">
                        {apt.reason || 'Scheduled visit'}
                      </div>
                      {apt.doctorId.startsWith('dept_') && apt.department && (
                        <div className="text-[11px] text-indigo-600 mt-0.5">
                          {apt.department} Dept Queue
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium capitalize text-slate-700">
                      <div>{apt.status.replace('-', ' ')}</div>
                      {(apt.status === 'scheduled' || apt.status === 'checked-in' || apt.status === 'waitlisted') && (
                        <div className={`text-[11px] font-mono normal-case tabular-nums ${isEmg ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                          {isEmg ? 'Immediate' : estWait <= 0 ? 'Next up' : `~${estWait} min`}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        {apt.status === 'scheduled' && (
                          <button
                            type="button"
                            disabled={checkingInId === apt.id}
                            onClick={() => void handleQuickCheckIn(apt)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            Check In
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPatientHistoryById(apt.patientId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          <History className="w-3.5 h-3.5 text-slate-500" />
                          Prev History
                        </button>
                        {!apt.prescriptionId && (
                          <button
                            type="button"
                            onClick={() => void handleConsultAppointment(apt)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
                          >
                            <Stethoscope className="w-3.5 h-3.5" />
                            Consult &amp; Rx
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Main Split: Recent Prescriptions & Upcoming Follow-ups */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Prescriptions</h2>
            <button
              type="button"
              onClick={() => onNavigate('prescriptions')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              View All
            </button>
          </div>
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : recentPrescriptions.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500">No prescriptions authored under this doctor account yet.</p>
              <button
                type="button"
                onClick={() => onNewPrescription()}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Create First Prescription
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Rx Number</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPrescriptions.map((rx) => (
                    <tr key={rx.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-5 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                        {rx.rxNumber}
                        <div className="text-[11px] text-slate-400">{rx.visitDate}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{rx.patientName}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[200px]">
                          {rx.diagnosis || rx.chiefComplaint || 'Draft clinical entry'}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            rx.status === 'finalized' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {rx.status === 'finalized' ? 'Finalized' : 'Draft'}
                        </span>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {rx.medicines.length} med{rx.medicines.length === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onPrintPrescription(rx)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                            title="Print prescription"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Print
                          </button>
                          {rx.status === 'draft' ? (
                            <button
                              type="button"
                              onClick={() => onResumeDraft(rx)}
                              className="text-xs font-medium text-teal-700 hover:text-teal-900"
                            >
                              Resume
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onNavigate('prescriptions')}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Upcoming Follow-ups */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Upcoming Follow-ups</h2>
            <CalendarClock className="w-4 h-4 text-slate-400" />
          </div>
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : upcomingFollowUps.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No scheduled follow-up dates in your upcoming queue.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingFollowUps.map((rx) => (
                <div key={rx.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {rx.patientName}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {rx.patientUhid} · {rx.diagnosis || 'Clinical follow-up'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-medium text-teal-800 tabular-nums">
                      {rx.followUpDate}
                    </div>
                    <div className="text-[11px] text-slate-400">{rx.rxNumber}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Assigned Patients */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Recent Patients</h2>
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
          >
            All Authorized Patients
          </button>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : recentPatients.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No patients are currently assigned to {effectiveDoctorName}. Register a patient or ask Reception to assign one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">UHID</th>
                  <th className="py-2.5 px-4">Patient Name</th>
                  <th className="py-2.5 px-4">Demographics</th>
                  <th className="py-2.5 px-4">Last Visit</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentPatients.map((pat) => (
                  <tr key={pat.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-6 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {pat.uhid}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {pat.fullName}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {pat.age} yrs · {pat.gender}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {pat.lastVisitDate}
                    </td>
                    <td className="py-2.5 px-6 text-right whitespace-nowrap space-x-4">
                      <button
                        type="button"
                        onClick={() => onOpenPatientProfile(pat)}
                        className="text-xs font-medium text-slate-700 hover:text-slate-900"
                      >
                        Prev History
                      </button>
                      <button
                        type="button"
                        onClick={() => onNewPrescription(pat)}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        New Rx
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
