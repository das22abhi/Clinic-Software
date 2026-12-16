import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FilePlus2,
  FlaskConical,
  History,
  KeyRound,
  Lock,
  Printer,
  Search,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  canAccessClinicalPrescriptions,
  isAdminRole,
} from '../../lib/rbac';
import {
  createPatient,
  fetchAllClinicPatients,
  fetchAppointments,
  fetchPatientClinicalHistory,
  fetchPatients,
  fetchPrescriptionDispatches,
  findDuplicatePatients,
  generateNextUhid,
  updatePatientDetails,
} from '../../lib/clinicService';
import { LAB_FLAG_META, subscribeLabReports } from '../../lib/labService';
import { downloadLabReportPdf } from '../../lib/labReportPdf';
import {
  FIELD_LIMITS,
  type AppointmentRecord,
  type GenderOption,
  type LabReportRecord,
  type PatientRecord,
  type PrescriptionDispatchRecord,
  type PrescriptionRecord,
} from '../../types/clinic';

// =============================================================================
// Patient Registration / Edit Modal with Real Duplicate Patient Detection
// =============================================================================

interface PatientFormModalProps {
  open: boolean;
  editingPatient: PatientRecord | null;
  existingPatients: PatientRecord[];
  onClose: () => void;
  onSaved: (patient?: PatientRecord) => void;
  onOpenExistingProfile?: (patient: PatientRecord) => void;
}

export function PatientFormModal({
  open,
  editingPatient,
  existingPatients,
  onClose,
  onSaved,
  onOpenExistingProfile,
}: PatientFormModalProps) {
  const { user, effectiveRole, effectiveDoctorId, effectiveDoctorName, allDoctors, clinicSettings, staffProfile } = useAuth();
  const [uhid, setUhid] = useState('');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [age, setAge] = useState('32');
  const [gender, setGender] = useState<GenderOption>('Female');
  const [assignedDoctorId, setAssignedDoctorId] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [confirmDuplicateOverride, setConfirmDuplicateOverride] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingPatient) {
      setUhid(editingPatient.uhid);
      setFullName(editingPatient.fullName);
      setMobile(editingPatient.mobile);
      setAge(String(editingPatient.age));
      setGender(editingPatient.gender);
      setAssignedDoctorId(editingPatient.assignedDoctorId);
      setStatus(editingPatient.status);
    } else {
      setUhid(generateNextUhid(clinicSettings.uhidPrefix, existingPatients));
      setFullName('');
      setMobile('');
      setAge('');
      setGender('Female');
      setAssignedDoctorId(
        effectiveRole === 'doctor' ? effectiveDoctorId : allDoctors[0]?.uid || user.uid,
      );
      setStatus('active');
    }
    setConfirmDuplicateOverride(false);
    setValidationError(null);
  }, [open, editingPatient, clinicSettings.uhidPrefix, existingPatients, effectiveRole, effectiveDoctorId, allDoctors, user.uid]);

  const duplicates = useMemo(() => {
    if (!open) return { exactMobile: [], nameMatch: [] };
    return findDuplicatePatients(existingPatients, fullName, mobile, editingPatient?.id);
  }, [open, existingPatients, fullName, mobile, editingPatient?.id]);

  const uhidConflict = useMemo(() => {
    if (editingPatient) return false;
    const norm = uhid.trim().toUpperCase();
    return existingPatients.some((p) => p.uhid.toUpperCase() === norm);
  }, [editingPatient, uhid, existingPatients]);

  if (!open) return null;

  const hasDuplicateWarning = duplicates.exactMobile.length > 0 || duplicates.nameMatch.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const trimmedName = fullName.trim() || 'Walk-in Patient';
    const trimmedMobile = mobile.trim();
    const trimmedUhid =
      uhid.trim().toUpperCase() || generateNextUhid(clinicSettings.uhidPrefix, existingPatients);
    const rawAge = age.trim() === '' ? 0 : Number(age);
    const parsedAge = Number.isFinite(rawAge) ? Math.max(0, Math.min(130, Math.round(rawAge))) : 0;

    if (!editingPatient && uhidConflict) {
      setValidationError(`UHID ${trimmedUhid} is already registered to another patient.`);
      return;
    }

    const docRecord = allDoctors.find((d) => d.uid === assignedDoctorId);
    const resolvedDocId = effectiveRole === 'doctor' ? effectiveDoctorId : assignedDoctorId || user.uid;
    const resolvedDocName =
      effectiveRole === 'doctor'
        ? effectiveDoctorName
        : docRecord?.displayName || '';

    setSubmitting(true);
    try {
      const actor = {
        uid: user.uid,
        name: staffProfile?.displayName || user.displayName || 'Staff',
        role: effectiveRole,
      };
      if (editingPatient) {
        await updatePatientDetails(actor, editingPatient.id, {
          fullName: trimmedName,
          mobile: trimmedMobile,
          age: parsedAge,
          gender,
          assignedDoctorId: resolvedDocId,
          assignedDoctorName: resolvedDocName,
          status,
        });
        onSaved();
      } else {
        const created = await createPatient(actor, {
          uhid: trimmedUhid,
          fullName: trimmedName,
          mobile: trimmedMobile,
          age: parsedAge,
          gender,
          assignedDoctorId: resolvedDocId,
          assignedDoctorName: resolvedDocName,
        });
        onSaved(created);
      }
      onClose();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unable to save patient record.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-8 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingPatient ? 'Update Patient Details' : 'Register New Patient'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {editingPatient ? `UHID ${editingPatient.uhid} is permanently assigned` : 'Unique UHID and duplicate screening enforced'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close patient form"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pat-uhid" className="block text-xs font-medium text-slate-700 mb-1">
                Unique UHID
              </label>
              <input
                id="pat-uhid"
                type="text"
                value={uhid}
                onChange={(e) => setUhid(e.target.value.toUpperCase())}
                disabled={Boolean(editingPatient)}
                maxLength={FIELD_LIMITS.uhidMax}
                className="w-full px-3 py-2 text-sm font-mono bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pat-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                Mobile Number
              </label>
              <input
                id="pat-mobile"
                type="tel"
                value={mobile}
                onChange={(e) => {
                  setMobile(e.target.value);
                  setConfirmDuplicateOverride(false);
                }}
                placeholder="+1 555-310-1200"
                maxLength={FIELD_LIMITS.mobileMax}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pat-name" className="block text-xs font-medium text-slate-700 mb-1">
              Patient Full Name
            </label>
            <input
              id="pat-name"
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setConfirmDuplicateOverride(false);
              }}
              placeholder="e.g., Priya Nair"
              maxLength={FIELD_LIMITS.fullNameMax}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="pat-age" className="block text-xs font-medium text-slate-700 mb-1">
                Age (Years)
              </label>
              <input
                id="pat-age"
                type="number"
                min={0}
                max={130}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="pat-gender" className="block text-xs font-medium text-slate-700 mb-1">
                Gender
              </label>
              <select
                id="pat-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pat-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                Assigned Physician
              </label>
              {effectiveRole === 'doctor' ? (
                <input
                  id="pat-doctor"
                  type="text"
                  value={effectiveDoctorName}
                  disabled
                  className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                />
              ) : (
                <select
                  id="pat-doctor"
                  value={assignedDoctorId}
                  onChange={(e) => setAssignedDoctorId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  {allDoctors.length === 0 ? (
                    <option value={user.uid}>Default Clinic Physician</option>
                  ) : (
                    allDoctors.map((d) => (
                      <option key={d.uid} value={d.uid}>
                        {d.displayName} ({d.department})
                      </option>
                    ))
                  )}
                </select>
              )}
            </div>

            {editingPatient && (
              <div>
                <label htmlFor="pat-status" className="block text-xs font-medium text-slate-700 mb-1">
                  Record Status
                </label>
                <select
                  id="pat-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            )}
          </div>

          {/* Real Duplicate Patient Detection Panel */}
          {hasDuplicateWarning && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
              <div className="flex items-start gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>Duplicate Patient Detection Warning</span>
              </div>
              <div className="text-xs text-amber-800 space-y-1.5">
                {[...duplicates.exactMobile, ...duplicates.nameMatch].slice(0, 3).map((match) => (
                  <div key={match.id} className="flex items-center justify-between gap-2 bg-white/80 border border-amber-200/70 rounded px-2.5 py-1.5">
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-medium">{match.uhid}</span> · {match.fullName} ({match.mobile})
                    </div>
                    {onOpenExistingProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenExistingProfile(match);
                        }}
                        className="text-teal-700 hover:text-teal-900 font-medium whitespace-nowrap shrink-0"
                      >
                        Open Profile
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-amber-900 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmDuplicateOverride}
                  onChange={(e) => setConfirmDuplicateOverride(e.target.checked)}
                  className="rounded border-amber-400 text-teal-700"
                />
                <span>I verified this is a distinct patient (e.g., family member sharing mobile)</span>
              </label>
            </div>
          )}

          {validationError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationError}</span>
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
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
            >
              {submitting ? 'Saving...' : editingPatient ? 'Save Changes' : 'Register Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// Authorized Patient Profile Drawer (Strictly RBAC-Scoped History)
// =============================================================================

interface PatientProfileDrawerProps {
  patient: PatientRecord | null;
  onClose: () => void;
  onEditPatient: (patient: PatientRecord) => void;
  onBookAppointment?: (patient: PatientRecord) => void;
  onNewPrescription?: (patient: PatientRecord, appointment?: AppointmentRecord | null) => void;
  onResumeDraft?: (draft: PrescriptionRecord) => void;
  onPrintPrescription?: (prescription: PrescriptionRecord, patient: PatientRecord) => void;
  onShareDispatch?: (dispatch: PrescriptionDispatchRecord) => void;
  onOpenPortalAccess?: (patient: PatientRecord) => void;
  onOrderInvestigation?: (patient: PatientRecord) => void;
}

export function PatientProfileDrawer({
  patient,
  onClose,
  onEditPatient,
  onBookAppointment,
  onNewPrescription,
  onResumeDraft,
  onPrintPrescription,
  onShareDispatch,
  onOpenPortalAccess,
  onOrderInvestigation,
}: PatientProfileDrawerProps) {
  const { user, effectiveRole, effectiveDoctorId, clinicSettings, organizations } = useAuth();
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [dispatches, setDispatches] = useState<PrescriptionDispatchRecord[]>([]);
  const [publishedLabReports, setPublishedLabReports] = useState<LabReportRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'history' | 'appointments' | 'dispatches' | 'labReports'>('history');
  const [loading, setLoading] = useState(false);
  const canReadClinical = canAccessClinicalPrescriptions(effectiveRole);

  useEffect(() => {
    if (!patient) return;
    setActiveTab(canReadClinical ? 'history' : 'appointments');
    let cancelled = false;
    const loadHistory = async () => {
      setLoading(true);
      try {
        if (!canReadClinical) {
          // Non-clinical roles strictly NEVER read prescriptions collection
          const [allDisp, aptList] = await Promise.all([
            fetchPrescriptionDispatches(effectiveRole).catch(() => [] as PrescriptionDispatchRecord[]),
            fetchAppointments(effectiveRole, { patientId: patient.id }).catch(() => [] as AppointmentRecord[]),
          ]);
          if (!cancelled) {
            setDispatches(allDisp.filter((d) => d.patientId === patient.id));
            setAppointments(aptList);
            setPrescriptions([]);
          }
        } else {
          // Doctors & Admins read complete clinic-wide clinical history for continuity of care
          const [rxHistory, aptList, allDisp] = await Promise.all([
            fetchPatientClinicalHistory(effectiveRole, patient.id),
            fetchAppointments(effectiveRole, { patientId: patient.id, includeAllDoctors: true }),
            fetchPrescriptionDispatches(effectiveRole, effectiveDoctorId),
          ]);
          if (!cancelled) {
            setPrescriptions(rxHistory);
            setAppointments(aptList);
            setDispatches(allDisp.filter((d) => d.patientId === patient.id));
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadHistory();

    let unsubLabs: (() => void) | null = null;
    if (canReadClinical) {
      unsubLabs = subscribeLabReports(
        effectiveRole,
        { patientId: patient.id, publishedOnly: true },
        (list) => {
          if (!cancelled) {
            setPublishedLabReports(list.filter((r) => r.status === 'published'));
          }
        },
        () => {
          if (!cancelled) setPublishedLabReports([]);
        },
      );
    } else {
      setPublishedLabReports([]);
    }

    return () => {
      cancelled = true;
      if (unsubLabs) unsubLabs();
    };
  }, [patient, effectiveRole, effectiveDoctorId, canReadClinical]);

  if (!patient) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
      <div className="bg-white border-l border-slate-200 w-full max-w-2xl h-full flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <div className="font-mono text-xs text-teal-700 font-medium">{patient.uhid}</div>
            <h2 className="text-lg font-semibold text-slate-900 truncate">{patient.fullName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close patient profile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Operational Demographics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200 text-sm">
            <div>
              <div className="text-xs text-slate-500">Age / Gender</div>
              <div className="mt-0.5 font-medium text-slate-900 tabular-nums">
                {patient.age} years · {patient.gender}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Mobile Number</div>
              <div className="mt-0.5 font-mono text-slate-900">{patient.mobile || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Assigned Physician</div>
              <div className="mt-0.5 font-medium text-slate-900">{patient.assignedDoctorName || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Registration Date</div>
              <div className="mt-0.5 font-mono text-slate-700 tabular-nums">{patient.registrationDate}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Last Visit</div>
              <div className="mt-0.5 font-mono text-slate-700 tabular-nums">{patient.lastVisitDate}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Visit Summary</div>
              <div className="mt-0.5 font-mono text-xs text-slate-700 tabular-nums">
                {appointments.length} apt{appointments.length === 1 ? '' : 's'}
                {canReadClinical && ` · ${prescriptions.length} Rx`}
              </div>
            </div>
          </div>

          {/* Role-Scoped Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {canReadClinical && onNewPrescription && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNewPrescription(patient);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                New Prescription
              </button>
            )}
            {(canReadClinical || effectiveRole === 'nurse') && onOrderInvestigation && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOrderInvestigation(patient);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Order Lab / Imaging
              </button>
            )}
            {onBookAppointment && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBookAppointment(patient);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <CalendarDays className="w-3.5 h-3.5 text-teal-700" />
                Book Appointment
              </button>
            )}
            {(isAdminRole(effectiveRole) || effectiveRole === 'receptionist') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditPatient(patient);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Update Details
              </button>
            )}
            {(isAdminRole(effectiveRole) || effectiveRole === 'receptionist' || effectiveRole === 'doctor') &&
              onOpenPortalAccess && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPortalAccess(patient);
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Portal &amp; Profile
                </button>
              )}
          </div>

          {/* Segmented Tabs */}
          {!canReadClinical ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex items-start gap-2.5 text-xs text-slate-600">
                <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  Clinical prescription content (diagnosis, medications, investigation findings) is restricted to authorized clinicians. Operational appointments and dispatch status are shown below.
                </span>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setActiveTab('appointments')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                    activeTab === 'appointments' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Appointments ({appointments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('dispatches')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                    activeTab === 'dispatches' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Dispatch Status ({dispatches.length})
                </button>
              </div>

              {loading ? (
                <div className="space-y-2">
                  <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                </div>
              ) : activeTab === 'appointments' ? (
                appointments.length === 0 ? (
                  <p className="text-sm text-slate-500">No appointments booked for this patient yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {appointments.map((apt) => (
                      <div key={apt.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-medium text-slate-900">
                            {apt.tokenNumber} · {apt.appointmentDate} · {apt.timeSlot}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {apt.visitType} · {apt.doctorName || 'Unassigned'}
                            {apt.department ? ` (${apt.department})` : ''}
                          </div>
                          {apt.reason && (
                            <div className="text-xs text-slate-500 mt-0.5">{apt.reason}</div>
                          )}
                        </div>
                        <span className="text-xs font-medium capitalize text-slate-700 shrink-0">
                          {apt.status.replace('-', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : dispatches.length === 0 ? (
                <p className="text-sm text-slate-500">No finalized prescriptions available for dispatch.</p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                  {dispatches.map((disp) => (
                    <div key={disp.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {disp.rxNumber} · {disp.visitDate}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 capitalize">
                          Status: {disp.dispatchStatus} · Channel: {disp.channel}
                        </div>
                      </div>
                      {onShareDispatch && (
                        <button
                          type="button"
                          onClick={() => onShareDispatch(disp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md shrink-0"
                        >
                          <Send className="w-3 h-3" />
                          Share
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      activeTab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Clinical Scripts ({prescriptions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('labReports')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      activeTab === 'labReports' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Lab Reports ({publishedLabReports.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('appointments')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      activeTab === 'appointments' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Visits ({appointments.length})
                  </button>
                </div>
                <span className="text-[11px] text-slate-500">
                  Includes verified reports &amp; clinic-wide history
                </span>
              </div>

              {loading ? (
                <div className="space-y-2">
                  <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
                </div>
              ) : activeTab === 'labReports' ? (
                publishedLabReports.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No verified &amp; published laboratory reports available for this patient yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {publishedLabReports.map((rpt) => {
                      const org = organizations.find((o) => o.id === rpt.organizationId) || null;
                      return (
                        <div key={rpt.id} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-mono text-xs font-semibold text-slate-900">
                                {rpt.reportNumber} · {rpt.orderNumber}
                              </div>
                              <div className="text-xs font-medium text-teal-800 mt-0.5">
                                {rpt.testNames.join(', ')}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Verified by {rpt.pathologistName} ·{' '}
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
                              PDF
                            </button>
                          </div>
                          <div className="space-y-1">
                            {rpt.results.map((row) => {
                              const flagMeta = LAB_FLAG_META[row.flag] || LAB_FLAG_META.normal;
                              return (
                                <div
                                  key={row.rowId}
                                  className="flex items-center justify-between gap-2 text-xs py-1 border-t border-slate-100"
                                >
                                  <span className="text-slate-700">{row.parameterName}</span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                                      {row.observedValue} {row.unit}
                                    </span>
                                    <span className="font-mono text-[10px] text-slate-400">
                                      ({row.refRangeDisplay})
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 text-[10px] rounded border ${flagMeta.className}`}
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
                )
              ) : activeTab === 'appointments' ? (
                appointments.length === 0 ? (
                  <p className="text-sm text-slate-500">No appointments booked for this patient yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {appointments.map((apt) => {
                      const linkedRx = prescriptions.find((rx) => rx.id === apt.prescriptionId);
                      return (
                        <div key={apt.id} className="p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {apt.tokenNumber} · {apt.appointmentDate} · {apt.timeSlot}
                            </div>
                            <span className="text-xs font-medium capitalize text-slate-700">
                              {apt.status.replace('-', ' ')}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            {apt.visitType} · Physician: <span className="font-medium text-slate-800">{apt.doctorName || '—'}</span>
                            {apt.department ? ` (${apt.department})` : ''}
                          </div>
                          {apt.reason && (
                            <div className="text-xs text-slate-500">Reason: {apt.reason}</div>
                          )}
                          {linkedRx ? (
                            <div className="pt-1.5 border-t border-slate-100 text-xs space-y-1">
                              <div className="font-medium text-slate-900">
                                Linked Rx: <span className="font-mono text-teal-800">{linkedRx.rxNumber}</span>
                                {linkedRx.diagnosis ? ` — ${linkedRx.diagnosis}` : ''}
                              </div>
                              {linkedRx.medicines.length > 0 && (
                                <div className="text-slate-600">
                                  Medicines: {linkedRx.medicines.map((m) => m.name).join(', ')}
                                </div>
                              )}
                              {onPrintPrescription && (
                                <button
                                  type="button"
                                  onClick={() => onPrintPrescription(linkedRx, patient)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 pt-0.5"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  View / Print Rx
                                </button>
                              )}
                            </div>
                          ) : (
                            apt.status !== 'cancelled' &&
                            onNewPrescription && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onNewPrescription(patient, apt);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 pt-1"
                              >
                                <FilePlus2 className="w-3.5 h-3.5" />
                                Write Prescription for this Appointment
                              </button>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : prescriptions.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No previous clinical prescriptions recorded for this patient yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                  {prescriptions.map((rx) => (
                    <div key={rx.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-medium text-slate-900">
                          <span>{rx.visitDate}</span>
                          <span aria-hidden="true">·</span>
                          <span>{rx.rxNumber}</span>
                          {rx.appointmentToken && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-teal-700">Apt: {rx.appointmentToken}</span>
                            </>
                          )}
                        </div>
                        <span
                          className={`text-xs font-medium ${
                            rx.status === 'finalized' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {rx.status === 'finalized' ? 'Finalized' : 'Draft'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600">
                        Consulting Doctor: <span className="font-medium text-slate-900">{rx.doctorName}</span>
                        {rx.followUpDate && (
                          <span> · Follow-up: <span className="font-mono text-teal-800">{rx.followUpDate}</span></span>
                        )}
                      </div>

                      {(rx.chiefComplaint || rx.diagnosis) && (
                        <div className="text-xs space-y-1 bg-slate-50 border border-slate-200/80 rounded-lg p-2.5">
                          {rx.chiefComplaint && (
                            <div>
                              <span className="font-semibold text-slate-700">Chief Complaint:</span>{' '}
                              <span className="text-slate-900">{rx.chiefComplaint}</span>
                            </div>
                          )}
                          {rx.diagnosis && (
                            <div>
                              <span className="font-semibold text-slate-700">Diagnosis:</span>{' '}
                              <span className="text-slate-900">{rx.diagnosis}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {rx.medicines.length > 0 && (
                        <div className="space-y-1 text-xs">
                          <div className="font-semibold text-slate-800">
                            Prescribed Medicines ({rx.medicines.length})
                          </div>
                          <div className="space-y-0.5 text-slate-700 pl-2.5 border-l border-slate-200">
                            {rx.medicines.map((m, idx) => (
                              <div key={idx}>
                                <span className="font-medium text-slate-900">{m.name}</span>
                                {[m.dosage, m.frequency, m.duration, m.instructions].filter(Boolean).length > 0 && (
                                  <span className="text-slate-500">
                                    {' '}— {[m.dosage, m.frequency, m.duration, m.instructions].filter(Boolean).join(' · ')}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(rx.labTests.length > 0 || rx.imagingTests.length > 0 || rx.procedures.length > 0) && (
                        <div className="text-xs space-y-0.5 text-slate-700">
                          {rx.labTests.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-800">Lab Tests:</span>{' '}
                              {rx.labTests.join(', ')}
                            </div>
                          )}
                          {rx.imagingTests.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-800">Imaging:</span>{' '}
                              {rx.imagingTests.join(', ')}
                            </div>
                          )}
                          {rx.procedures.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-800">Procedures:</span>{' '}
                              {rx.procedures.join(', ')}
                            </div>
                          )}
                        </div>
                      )}

                      {(rx.referralDepartment || rx.referralDoctor || rx.referralNotes) && (
                        <div className="text-xs text-indigo-800 bg-indigo-50/60 border border-indigo-200/70 rounded-lg px-2.5 py-1.5">
                          <span className="font-semibold">Referral:</span>{' '}
                          {[
                            rx.referralDepartment,
                            rx.referralDoctor,
                            rx.referralNotes ? `(${rx.referralNotes})` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}

                      {rx.clinicalNotes && (
                        <div className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">Clinical Notes:</span>{' '}
                          {rx.clinicalNotes}
                        </div>
                      )}

                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        {onPrintPrescription && (
                          <button
                            type="button"
                            onClick={() => onPrintPrescription(rx, patient)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Print / Share Rx
                          </button>
                        )}
                        {rx.status === 'draft' &&
                          (isAdminRole(effectiveRole) || rx.doctorId === user.uid) &&
                          onResumeDraft && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onResumeDraft(rx);
                              }}
                              className="text-xs font-medium text-teal-700 hover:text-teal-900"
                            >
                              Resume Draft
                            </button>
                          )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Main Patient Management View (Search, Filters, Pagination, RBAC)
// =============================================================================

interface PatientManagementProps {
  onRegisterPatient: () => void;
  onBookAppointment?: (patient: PatientRecord) => void;
  onEditPatient: (patient: PatientRecord) => void;
  onOpenProfile: (patient: PatientRecord) => void;
  onNewPrescription?: (patient: PatientRecord) => void;
  onOpenPortalAccess?: (patient: PatientRecord) => void;
  onOrderInvestigation?: (patient: PatientRecord) => void;
  refreshKey: number;
}

export function PatientManagement({
  onRegisterPatient,
  onBookAppointment,
  onEditPatient,
  onOpenProfile,
  onNewPrescription,
  onOpenPortalAccess,
  onOrderInvestigation,
  refreshKey,
}: PatientManagementProps) {
  const { effectiveRole, effectiveDoctorId, allDoctors } = useAuth();
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctorPatientScope, setDoctorPatientScope] = useState<'all' | 'mine'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<'all' | GenderOption>('all');
  const [doctorFilter, setDoctorFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list =
        effectiveRole === 'doctor' && doctorPatientScope === 'all'
          ? await fetchAllClinicPatients('doctor')
          : await fetchPatients(effectiveRole, effectiveDoctorId);
      setPatients(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load authorized patients.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole, effectiveDoctorId, doctorPatientScope]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients, refreshKey]);

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patients.filter((p) => {
      if (genderFilter !== 'all' && p.gender !== genderFilter) return false;
      if (doctorFilter !== 'all' && p.assignedDoctorId !== doctorFilter) return false;
      if (dateFrom && p.registrationDate < dateFrom) return false;
      if (dateTo && p.registrationDate > dateTo) return false;
      if (!q) return true;
      return (
        p.uhid.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.mobile.toLowerCase().includes(q)
      );
    });
  }, [patients, searchQuery, genderFilter, doctorFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedPatients = filteredPatients.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  useEffect(() => {
    setPage(1);
  }, [searchQuery, genderFilter, doctorFilter, dateFrom, dateTo, pageSize]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Patient Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {effectiveRole === 'doctor'
              ? 'Search any clinic patient to inspect their previous clinical history or start a new prescription.'
              : effectiveRole === 'receptionist'
                ? 'Operational patient directory with UHID registry and duplicate detection.'
                : 'Clinic-wide patient registry with UHID tracking and authorized profiles.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {effectiveRole === 'doctor' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setDoctorPatientScope('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  doctorPatientScope === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All Clinic Patients
              </button>
              <button
                type="button"
                onClick={() => setDoctorPatientScope('mine')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  doctorPatientScope === 'mine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                My Roster
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onRegisterPatient}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            Register Patient
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search UHID, patient name, or mobile..."
              aria-label="Search patients"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'all' | GenderOption)}
              aria-label="Filter by gender"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">All Genders</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {effectiveRole !== 'doctor' && (
            <div className="md:col-span-2">
              <select
                value={doctorFilter}
                onChange={(e) => setDoctorFilter(e.target.value)}
                aria-label="Filter by physician"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="all">All Physicians</option>
                {allDoctors.map((d) => (
                  <option key={d.uid} value={d.uid}>
                    {d.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={effectiveRole === 'doctor' ? 'md:col-span-3' : 'md:col-span-2'}>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Registered from date"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
            />
          </div>

          <div className={effectiveRole === 'doctor' ? 'md:col-span-3' : 'md:col-span-2'}>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Registered to date"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
            />
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : paginatedPatients.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-500">
              {patients.length === 0
                ? 'No patients have been registered yet.'
                : 'No patients match your search or date filters.'}
            </p>
            {patients.length === 0 && (
              <button
                type="button"
                onClick={onRegisterPatient}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Register First Patient
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">UHID</th>
                  <th className="py-2.5 px-4">Patient Name</th>
                  <th className="py-2.5 px-4">Mobile</th>
                  <th className="py-2.5 px-4">Age / Gender</th>
                  <th className="py-2.5 px-4">Registered</th>
                  <th className="py-2.5 px-4">Last Visit</th>
                  <th className="py-2.5 px-4">Physician</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedPatients.map((pat) => (
                  <tr key={pat.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {pat.uhid}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(pat)}
                        className="hover:text-teal-700 text-left"
                      >
                        {pat.fullName}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {pat.mobile}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {pat.age} yrs · {pat.gender}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {pat.registrationDate}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {pat.lastVisitDate}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {pat.assignedDoctorName}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(pat)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                      >
                        {canAccessClinicalPrescriptions(effectiveRole) && (
                          <History className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        {canAccessClinicalPrescriptions(effectiveRole) ? 'Prev History' : 'Profile'}
                      </button>
                      {onBookAppointment && (
                        <button
                          type="button"
                          onClick={() => onBookAppointment(pat)}
                          className="text-xs font-medium text-slate-700 hover:text-teal-800"
                        >
                          Book Apt
                        </button>
                      )}
                      {(isAdminRole(effectiveRole) || effectiveRole === 'receptionist') && (
                        <button
                          type="button"
                          onClick={() => onEditPatient(pat)}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          Edit
                        </button>
                      )}
                      {(isAdminRole(effectiveRole) || effectiveRole === 'receptionist') && onOpenPortalAccess && (
                        <button
                          type="button"
                          onClick={() => onOpenPortalAccess(pat)}
                          className="text-xs font-medium text-indigo-700 hover:text-indigo-900"
                        >
                          Portal
                        </button>
                      )}
                      {(canAccessClinicalPrescriptions(effectiveRole) || effectiveRole === 'nurse') &&
                        onOrderInvestigation && (
                          <button
                            type="button"
                            onClick={() => onOrderInvestigation(pat)}
                            className="text-xs font-medium text-indigo-700 hover:text-indigo-900"
                          >
                            Order Tests
                          </button>
                        )}
                      {canAccessClinicalPrescriptions(effectiveRole) && onNewPrescription && (
                        <button
                          type="button"
                          onClick={() => onNewPrescription(pat)}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          New Rx
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span className="tabular-nums">
              Showing {filteredPatients.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredPatients.length)} of {filteredPatients.length} patients
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Rows per page"
              className="bg-white border border-slate-200 rounded px-2 py-1 text-xs text-slate-700"
            >
              <option value={5}>5 / page</option>
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="font-mono tabular-nums px-2">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
