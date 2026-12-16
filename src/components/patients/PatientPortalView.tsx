import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  ClipboardList,
  Download,
  FileCheck2,
  FlaskConical,
  HeartPulse,
  ShieldCheck,
  UserSquare2,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { fetchAppointments, fetchPatientClinicalHistory } from '../../lib/clinicService';
import { subscribeInvestigationOrders } from '../../lib/platformService';
import { LAB_FLAG_META, subscribeLabReports } from '../../lib/labService';
import { downloadLabReportPdf } from '../../lib/labReportPdf';
import { INVESTIGATION_STATUS_META } from '../../lib/rbac';
import type {
  AppointmentRecord,
  InvestigationOrderRecord,
  LabReportRecord,
  PrescriptionRecord,
} from '../../types/clinic';

export function PatientPortalView() {
  const { linkedPatient, clinicSettings, staffProfile, organizations } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [orders, setOrders] = useState<InvestigationOrderRecord[]>([]);
  const [labReports, setLabReports] = useState<LabReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!linkedPatient) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchAppointments('patient', { patientId: linkedPatient.id }).catch(() => []),
      fetchPatientClinicalHistory('patient', linkedPatient.id).catch(() => []),
    ])
      .then(([apts, rxs]) => {
        if (cancelled) return;
        setAppointments(apts.filter((a) => a.patientId === linkedPatient.id));
        setPrescriptions(rxs.filter((r) => r.status === 'finalized'));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load your health records.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsubOrders = subscribeInvestigationOrders(
      'patient',
      { patientId: linkedPatient.id },
      (list) => {
        if (!cancelled) setOrders(list);
      },
    );

    // Strictly subscribe ONLY to published verified laboratory reports (never drafts)
    const unsubReports = subscribeLabReports(
      'patient',
      { patientId: linkedPatient.id, publishedOnly: true },
      (list) => {
        if (!cancelled) setLabReports(list.filter((r) => r.status === 'published'));
      },
    );

    return () => {
      cancelled = true;
      unsubOrders();
      unsubReports();
    };
  }, [linkedPatient]);

  if (!linkedPatient) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-3">
        <UserSquare2 className="w-8 h-8 text-teal-700 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Patient Record Not Yet Linked</h1>
        <p className="text-sm text-slate-600">
          Your portal account ({staffProfile?.loginId || staffProfile?.displayName}) is active, but it has not been linked to a patient UHID yet. Please ask the clinic front desk to link your UHID in Patient Management.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
            <ShieldCheck className="w-4 h-4" />
            <span>{clinicSettings.clinicName} · Personal Patient Portal</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Welcome, {linkedPatient.fullName}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              UHID: <strong className="font-mono text-slate-900">{linkedPatient.uhid}</strong>
            </span>
            <span>
              {linkedPatient.age} yrs · {linkedPatient.gender}
            </span>
            {linkedPatient.bloodGroup && <span>Blood Group: {linkedPatient.bloodGroup}</span>}
            {linkedPatient.assignedDoctorName && (
              <span>Primary Physician: {linkedPatient.assignedDoctorName}</span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-4 gap-3 shrink-0">
          <div className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center">
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {appointments.length}
            </div>
            <div className="text-[11px] text-slate-500">Visits</div>
          </div>
          <div className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center">
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {prescriptions.length}
            </div>
            <div className="text-[11px] text-slate-500">Scripts</div>
          </div>
          <div className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center">
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {orders.length}
            </div>
            <div className="text-[11px] text-slate-500">Orders</div>
          </div>
          <div className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center">
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
              {labReports.length}
            </div>
            <div className="text-[11px] text-slate-500">Lab Reports</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Clinical Profile Summary */}
      {(linkedPatient.allergies?.length || linkedPatient.chronicConditions?.length) ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <HeartPulse className="w-3.5 h-3.5 text-red-600" />
              Recorded Allergies
            </div>
            <div className="mt-1.5 text-sm text-slate-900">
              {linkedPatient.allergies?.length ? linkedPatient.allergies.join(', ') : 'None recorded'}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Chronic Conditions</div>
            <div className="mt-1.5 text-sm text-slate-900">
              {linkedPatient.chronicConditions?.length
                ? linkedPatient.chronicConditions.join(', ')
                : 'None recorded'}
            </div>
          </div>
        </div>
      ) : null}

      {/* Published Laboratory Reports (Verified & Signed Only) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Published Laboratory Reports
            </h2>
          </div>
          <span className="text-xs text-slate-500 font-mono">{labReports.length}</span>
        </div>
        {labReports.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No verified laboratory reports published yet. Once your Pathologist verifies your results, they appear here automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {labReports.map((rpt) => {
              const org = organizations.find((o) => o.id === rpt.organizationId) || null;
              return (
                <div key={rpt.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {rpt.reportNumber}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs font-medium text-teal-800">
                          {rpt.testNames.join(', ')}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Verified by {rpt.pathologistName}
                        {rpt.pathologistQualification ? ` (${rpt.pathologistQualification})` : ''}
                        {' · '}
                        <span className="font-mono tabular-nums">
                          {rpt.publishedAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadLabReportPdf({
                          report: rpt,
                          organization: org,
                          clinicSettings,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download A4 PDF
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {rpt.results.slice(0, 6).map((row) => {
                      const flagMeta = LAB_FLAG_META[row.flag] || LAB_FLAG_META.normal;
                      return (
                        <div
                          key={row.rowId}
                          className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-slate-600 truncate">{row.parameterName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              Ref: {row.refRangeDisplay}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-slate-900">
                              {row.observedValue} {row.unit}
                            </div>
                            <span
                              className={`inline-block text-[9px] px-1.5 py-0.5 rounded border ${flagMeta.className}`}
                            >
                              {flagMeta.shortLabel}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Diagnostic Investigation Tracker */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Laboratory &amp; Imaging Orders
              </h2>
            </div>
            <span className="text-xs text-slate-500 font-mono">{orders.length}</span>
          </div>
          {loading ? (
            <div className="p-5 space-y-3">
              <div className="h-12 bg-slate-100 rounded animate-pulse" />
              <div className="h-12 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : orders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No laboratory or imaging investigations ordered yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {orders.map((order) => {
                const statusMeta = INVESTIGATION_STATUS_META[order.status];
                return (
                  <div key={order.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium border rounded ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.shortLabel}
                      </span>
                    </div>
                    <div className="text-sm text-slate-800">
                      {order.items.map((i) => i.name).join(', ')}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-x-3">
                      <span>Ordered {order.orderDate}</span>
                      <span>Centre: {order.targetOrganizationName}</span>
                      <span>Ref: {order.referringDoctorName}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Prescriptions & Visits */}
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">Finalized Prescriptions</h2>
              </div>
              <span className="text-xs text-slate-500 font-mono">{prescriptions.length}</span>
            </div>
            {prescriptions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No finalized prescriptions available yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {prescriptions.slice(0, 8).map((rx) => (
                  <div key={rx.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-900">{rx.rxNumber}</span>
                      <span className="text-slate-500 font-mono">{rx.visitDate}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      {rx.diagnosis || rx.chiefComplaint || 'Consultation Summary'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {rx.doctorName} · {rx.medicines.length} medicine(s)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">Appointments</h2>
              </div>
              <span className="text-xs text-slate-500 font-mono">{appointments.length}</span>
            </div>
            {appointments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No appointments scheduled.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {appointments.slice(0, 6).map((apt) => (
                  <div key={apt.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">
                        {apt.doctorName} · {apt.department}
                      </div>
                      <div className="text-slate-500 mt-0.5 font-mono">
                        {apt.appointmentDate} · {apt.timeSlot} · Token {apt.tokenNumber}
                      </div>
                    </div>
                    <span className="capitalize font-medium text-slate-700">{apt.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
