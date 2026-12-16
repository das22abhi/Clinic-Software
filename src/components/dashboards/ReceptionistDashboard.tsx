import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  Edit3,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { useToast } from '../ui/ToastProvider';
import {
  computeEstimatedWaitMinutes,
  fetchAppointments,
  fetchPatients,
  fetchPrescriptionDispatches,
  formatCurrentTimeLabel,
  getPriorityRank,
  updateAppointment,
} from '../../lib/clinicService';
import {
  getTodayIsoDate,
  maskMobileNumber,
  type AppointmentRecord,
  type NavSection,
  type PatientRecord,
  type PrescriptionDispatchRecord,
} from '../../types/clinic';

interface ReceptionistDashboardProps {
  onNavigate: (section: NavSection) => void;
  onRegisterPatient: () => void;
  onBookAppointment: () => void;
  onEditPatient: (patient: PatientRecord) => void;
  onShareDispatch: (dispatch: PrescriptionDispatchRecord) => void;
  refreshKey: number;
}

const DISPATCH_STATUS_STYLE: Record<PrescriptionDispatchRecord['dispatchStatus'], { label: string; cls: string }> = {
  pending: { label: 'Pending', cls: 'text-amber-700' },
  ready: { label: 'Ready to Share', cls: 'text-teal-700' },
  shared: { label: 'Shared', cls: 'text-emerald-700' },
  delivered: { label: 'Delivered', cls: 'text-emerald-800' },
};

/**
 * Receptionist Dashboard — Operational Access Only.
 * Strictly NEVER queries `prescriptions` or displays restricted clinical data
 * (diagnosis, clinical notes, medications, lab/imaging findings).
 */
export function ReceptionistDashboard({
  onNavigate,
  onRegisterPatient,
  onBookAppointment,
  onEditPatient,
  onShareDispatch,
  refreshKey,
}: ReceptionistDashboardProps) {
  const { user, staffProfile, clinicSettings } = useAuth();
  const { notify } = useToast();
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [dispatches, setDispatches] = useState<PrescriptionDispatchRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [deskFilter, setDeskFilter] = useState<'all' | 'scheduled' | 'checked-in' | 'waitlisted' | 'referrals'>('all');
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOperationalData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [patList, dispList, aptList] = await Promise.all([
        fetchPatients('receptionist'),
        fetchPrescriptionDispatches('receptionist'),
        fetchAppointments('receptionist'),
      ]);
      setPatients(patList);
      setDispatches(dispList);
      setAppointments(aptList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operational front-desk records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOperationalData();
  }, [loadOperationalData, refreshKey]);

  const today = getTodayIsoDate();
  const todaysAppointments = appointments
    .filter((a) => a.appointmentDate === today && a.status !== 'cancelled')
    .sort((a, b) => {
      const pr = getPriorityRank(a.priority) - getPriorityRank(b.priority);
      if (pr !== 0) return pr;
      return a.tokenNumber.localeCompare(b.tokenNumber);
    });
  const filteredDeskAppointments = todaysAppointments.filter((a) => {
    if (deskFilter === 'scheduled') return a.status === 'scheduled';
    if (deskFilter === 'checked-in') return a.status === 'checked-in';
    if (deskFilter === 'waitlisted') return a.status === 'waitlisted';
    if (deskFilter === 'referrals') return a.visitType === 'Referral';
    return true;
  });
  const todaysRegistrations = patients.filter((p) => p.registrationDate === today);
  const awaitingDispatch = dispatches.filter(
    (d) => d.dispatchStatus === 'pending' || d.dispatchStatus === 'ready',
  );
  const sharedToday = dispatches.filter((d) => d.sharedDate === today);

  const recentRegistrations = patients.slice(0, 6);
  const recentDispatches = dispatches.slice(0, 6);

  const handleFrontDeskCheckIn = async (apt: AppointmentRecord) => {
    setCheckingInId(apt.id);
    try {
      await updateAppointment(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Front Desk',
          role: 'receptionist',
        },
        apt,
        { status: 'checked-in', checkedInAt: apt.checkedInAt || formatCurrentTimeLabel() },
      );
      await loadOperationalData();
      notify(`${apt.patientName} (${apt.tokenNumber}) checked in for ${apt.doctorName || 'consultation'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check in appointment.');
    } finally {
      setCheckingInId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Front-Desk Operations
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Patient registrations, demographic updates, and authorized prescription dispatch tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOperationalData()}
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

      {/* Quick Actions */}
      <section aria-label="Receptionist quick actions" className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onBookAppointment}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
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
          onClick={() => onNavigate('appointments')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <CalendarDays className="w-4 h-4 text-teal-700" />
          Appointments ({todaysAppointments.length})
        </button>
        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Search className="w-4 h-4 text-slate-500" />
          Search Patient
        </button>
        <button
          type="button"
          onClick={() => {
            if (recentRegistrations[0]) {
              onEditPatient(recentRegistrations[0]);
            } else {
              onNavigate('patients');
            }
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Edit3 className="w-4 h-4 text-slate-500" />
          Update Patient Details
        </button>
        <button
          type="button"
          onClick={() => onNavigate('dispatches')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4 text-slate-500" />
          Authorized Prescription Sharing
        </button>
        <button
          type="button"
          onClick={() => onNavigate('bills')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Receipt className="w-4 h-4 text-slate-500" />
          Bills &amp; Invoices
        </button>
      </section>

      {/* Operational KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="h-3.5 w-32 bg-slate-100 rounded animate-pulse" />
                <div className="h-7 w-14 bg-slate-200 rounded animate-pulse" />
              </div>
            ))
          : [
              {
                label: "Today's Appointments",
                value: todaysAppointments.length,
                hint: `${todaysAppointments.filter((a) => a.status === 'checked-in' || a.status === 'scheduled').length} waiting`,
                section: 'appointments' as NavSection,
              },
              {
                label: "Today's Patient Registrations",
                value: todaysRegistrations.length,
                hint: `${patients.length} total clinic roster`,
                section: 'patients' as NavSection,
              },
              {
                label: 'Awaiting Prescription Dispatch',
                value: awaitingDispatch.length,
                hint: 'Finalized scripts ready to share',
                section: 'dispatches' as NavSection,
              },
              {
                label: 'Dispatches Shared Today',
                value: sharedToday.length,
                hint: `${dispatches.length} total tracked`,
                section: 'dispatches' as NavSection,
              },
            ].map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={() => onNavigate(kpi.section)}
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

      {/* Live Front-Desk Check-In Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Today&apos;s Check-In Queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              One-click patient arrival check-in across all clinic physicians and referred departments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: `All (${todaysAppointments.length})` },
                  { id: 'scheduled', label: 'Scheduled' },
                  { id: 'checked-in', label: 'Checked-In' },
                  { id: 'waitlisted', label: 'Waitlist' },
                  { id: 'referrals', label: 'Referrals' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDeskFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    deskFilter === tab.id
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
              Open Full Queue
            </button>
          </div>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredDeskAppointments.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {deskFilter === 'all'
              ? `No appointments scheduled for today (${today}).`
              : `No ${deskFilter} appointments in today's schedule.`}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Token &amp; Slot</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Physician / Dept</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDeskAppointments.slice(0, 6).map((apt) => {
                  const isEmg = apt.priority === 'emergency';
                  const showWait =
                    apt.status === 'scheduled' ||
                    apt.status === 'checked-in' ||
                    apt.status === 'waitlisted';
                  const estWait = showWait
                    ? computeEstimatedWaitMinutes(
                        todaysAppointments,
                        apt,
                        clinicSettings.avgConsultationMinutes ?? 15,
                      )
                    : 0;
                  return (
                  <tr
                    key={apt.id}
                    className={
                      isEmg && apt.status !== 'completed'
                        ? 'bg-red-50/40 hover:bg-red-50/70 transition-colors'
                        : 'hover:bg-slate-50/70 transition-colors'
                    }
                  >
                    <td className="py-2.5 px-5 font-mono text-xs tabular-nums whitespace-nowrap">
                      <span className={isEmg ? 'font-bold text-red-700' : 'font-semibold text-slate-900'}>
                        {apt.tokenNumber}
                      </span>
                      <div className="text-[11px] text-slate-400">{apt.timeSlot}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{apt.patientName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {apt.patientUhid}
                        {apt.patientMobile ? ` · ${maskMobileNumber(apt.patientMobile)}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      <div className="font-medium">{apt.doctorName || 'Unassigned'}</div>
                      {apt.department && (
                        <div className="text-[11px] text-slate-500">{apt.department}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium capitalize text-slate-700">
                      <div>
                        {isEmg && <span className="font-bold text-red-700 normal-case">EMERGENCY · </span>}
                        <span className={apt.visitType === 'Referral' ? 'text-indigo-700' : ''}>
                          {apt.visitType}
                        </span>{' '}
                        <span className="text-slate-300" aria-hidden="true">·</span>{' '}
                        {apt.status.replace('-', ' ')}
                      </div>
                      {showWait && (
                        <div className={`text-[11px] font-mono normal-case tabular-nums ${isEmg ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                          {isEmg ? 'Immediate' : estWait <= 0 ? 'Next up' : `~${estWait} min`}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-5 text-right whitespace-nowrap">
                      {apt.status === 'scheduled' ? (
                        <button
                          type="button"
                          disabled={checkingInId === apt.id}
                          onClick={() => void handleFrontDeskCheckIn(apt)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Check In
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigate('appointments')}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          View in Queue
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Operational Tables Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Registrations */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Registrations</h2>
            <button
              type="button"
              onClick={() => onNavigate('patients')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Manage Patients
            </button>
          </div>
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : recentRegistrations.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500">No patients registered yet.</p>
              <button
                type="button"
                onClick={onRegisterPatient}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Register First Patient
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">UHID</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Assigned Doctor</th>
                    <th className="py-2.5 px-5 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentRegistrations.map((pat) => (
                    <tr key={pat.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {pat.uhid}
                        <div className="text-[11px] text-slate-400">{pat.registrationDate}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{pat.fullName}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {pat.age} yrs · {pat.gender} · {maskMobileNumber(pat.mobile)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {pat.assignedDoctorName}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEditPatient(pat)}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          Update
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Authorized Prescription Dispatch Status (Zero Clinical Data) */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Authorized Prescription Dispatch Status
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('dispatches')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Full Queue
            </button>
          </div>
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : recentDispatches.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No finalized prescriptions awaiting dispatch yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Rx Number</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Dispatch Status</th>
                    <th className="py-2.5 px-5 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentDispatches.map((disp) => {
                    const meta = DISPATCH_STATUS_STYLE[disp.dispatchStatus];
                    return (
                      <tr key={disp.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-5 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                          {disp.rxNumber}
                          <div className="text-[11px] text-slate-400">{disp.visitDate}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{disp.patientName}</div>
                          <div className="text-xs text-slate-500">
                            {disp.patientUhid} · {disp.doctorName}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className={`text-xs font-medium ${meta.cls}`}>{meta.label}</div>
                          <div className="text-[11px] text-slate-400 capitalize">
                            {disp.channel === 'none' ? 'Not dispatched' : `${disp.channel} (${disp.sharedCount}x)`}
                          </div>
                        </td>
                        <td className="py-2.5 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onShareDispatch(disp)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900"
                          >
                            {disp.sharedCount > 0 ? 'Resend' : 'Share'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Clear Clinical Privacy Boundary Notice */}
      <div className="bg-slate-100/80 border border-slate-200 rounded-xl px-5 py-3.5 flex items-center gap-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
        <span>
          Role boundary enforced: Clinical diagnoses, medication dosages, and investigation notes are isolated from front-desk views. Only authorized dispatch metadata is accessible here.
        </span>
      </div>
    </div>
  );
}
