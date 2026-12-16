import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CopyPlus,
  FilePenLine,
  FlaskConical,
  History,
  Plus,
  Printer,
  Search,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { canAccessClinicalPrescriptions, isAdminRole } from '../../lib/rbac';
import type { InvestigationOrderPrefill } from '../investigations/InvestigationOrderModal';
import {
  fetchAllClinicPatients,
  fetchAppointments,
  fetchMasterCatalogs,
  fetchPatientClinicalHistory,
  fetchPrescriptions,
  savePrescription,
} from '../../lib/clinicService';
import {
  FIELD_LIMITS,
  getOffsetIsoDate,
  getTodayIsoDate,
  type AppointmentRecord,
  type MasterImagingRecord,
  type MasterLabTestRecord,
  type MasterMedicineRecord,
  type MasterProcedureRecord,
  type PatientRecord,
  type PrescriptionMedicineItem,
  type PrescriptionRecord,
  type PrescriptionStatus,
} from '../../types/clinic';

const STANDARD_REFERRAL_DEPARTMENTS = [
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

// =============================================================================
// Prescription Composer Modal (Admin & Doctor Only — Master Catalog Backed)
// =============================================================================

interface PrescriptionComposerModalProps {
  open: boolean;
  initialPatient: PatientRecord | null;
  appointment?: AppointmentRecord | null;
  editingDraft: PrescriptionRecord | null;
  onClose: () => void;
  onSaved: () => void;
  onSavedAndPrint?: (prescription: PrescriptionRecord, patient: PatientRecord) => void;
  onOrderInvestigations?: (prefill: InvestigationOrderPrefill) => void;
}

export function PrescriptionComposerModal({
  open,
  initialPatient,
  appointment,
  editingDraft,
  onClose,
  onSaved,
  onSavedAndPrint,
  onOrderInvestigations,
}: PrescriptionComposerModalProps) {
  const { user, effectiveRole, effectiveDoctorId, effectiveDoctorName, allDoctors, staffProfile, clinicSettings } = useAuth();
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [masterMedicines, setMasterMedicines] = useState<MasterMedicineRecord[]>([]);
  const [masterLabs, setMasterLabs] = useState<MasterLabTestRecord[]>([]);
  const [masterImaging, setMasterImaging] = useState<MasterImagingRecord[]>([]);
  const [masterProcedures, setMasterProcedures] = useState<MasterProcedureRecord[]>([]);
  const [loadingMasters, setLoadingMasters] = useState(false);

  // Patient Previous Clinical History (across all clinic doctors)
  const [pastPrescriptions, setPastPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [pastAppointments, setPastAppointments] = useState<AppointmentRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [repeatedNotice, setRepeatedNotice] = useState<string | null>(null);

  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [medicines, setMedicines] = useState<PrescriptionMedicineItem[]>([]);
  const [labTests, setLabTests] = useState<string[]>([]);
  const [imagingTests, setImagingTests] = useState<string[]>([]);
  const [procedures, setProcedures] = useState<string[]>([]);
  const [referralDepartment, setReferralDepartment] = useState('');
  const [referralDoctor, setReferralDoctor] = useState('');
  const [referralDoctorId, setReferralDoctorId] = useState('');
  const [referralDate, setReferralDate] = useState(getTodayIsoDate());
  const [referralNotes, setReferralNotes] = useState('');
  const [customReferralDeptMode, setCustomReferralDeptMode] = useState(false);
  const [externalReferralDocMode, setExternalReferralDocMode] = useState(false);

  const [medPicker, setMedPicker] = useState('');
  const [customMedName, setCustomMedName] = useState('');
  const [medSearch, setMedSearch] = useState('');
  const [testSearch, setTestSearch] = useState('');
  const [customLabInput, setCustomLabInput] = useState('');
  const [customImgInput, setCustomImgInput] = useState('');
  const [customProcInput, setCustomProcInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !canAccessClinicalPrescriptions(effectiveRole)) return;
    let cancelled = false;
    const loadResources = async () => {
      setLoadingMasters(true);
      try {
        const [patList, catalogs] = await Promise.all([
          fetchAllClinicPatients(effectiveRole),
          fetchMasterCatalogs(effectiveRole),
        ]);
        if (cancelled) return;
        const mergedPatients =
          initialPatient && !patList.some((p) => p.id === initialPatient.id)
            ? [initialPatient, ...patList]
            : patList;
        setPatients(mergedPatients);
        setMasterMedicines(catalogs.medicines.filter((m) => m.active));
        setMasterLabs(catalogs.labTests.filter((l) => l.active));
        setMasterImaging(catalogs.imaging.filter((i) => i.active));
        setMasterProcedures(catalogs.procedures.filter((p) => p.active));

        if (editingDraft) {
          setSelectedPatientId(editingDraft.patientId);
          setChiefComplaint(editingDraft.chiefComplaint);
          setDiagnosis(editingDraft.diagnosis);
          setClinicalNotes(editingDraft.clinicalNotes);
          setFollowUpDate(editingDraft.followUpDate);
          setMedicines(editingDraft.medicines.length > 0 ? editingDraft.medicines : []);
          setLabTests(editingDraft.labTests);
          setImagingTests(editingDraft.imagingTests);
          setProcedures(editingDraft.procedures);
          setReferralDepartment(editingDraft.referralDepartment || '');
          const matchedRefDoc = allDoctors.find(
            (d) =>
              (editingDraft.referralDoctorId && d.uid === editingDraft.referralDoctorId) ||
              (editingDraft.referralDoctor &&
                d.displayName.trim().toLowerCase() ===
                  editingDraft.referralDoctor.trim().toLowerCase()),
          );
          if (matchedRefDoc) {
            setReferralDoctorId(matchedRefDoc.uid);
            setReferralDoctor(matchedRefDoc.displayName);
            setExternalReferralDocMode(false);
          } else {
            setReferralDoctorId('');
            setReferralDoctor(editingDraft.referralDoctor || '');
            setExternalReferralDocMode(Boolean(editingDraft.referralDoctor));
          }
          const knownDepts = new Set([
            ...allDoctors.map((d) => d.department).filter(Boolean),
            ...STANDARD_REFERRAL_DEPARTMENTS,
          ]);
          setCustomReferralDeptMode(
            Boolean(editingDraft.referralDepartment && !knownDepts.has(editingDraft.referralDepartment)),
          );
          setReferralDate(getTodayIsoDate());
          setReferralNotes(editingDraft.referralNotes || '');
        } else {
          setSelectedPatientId(initialPatient?.id || mergedPatients[0]?.id || '');
          setChiefComplaint(appointment?.reason || '');
          setDiagnosis('');
          setClinicalNotes('');
          setFollowUpDate('');
          setMedicines([]);
          setLabTests([]);
          setImagingTests([]);
          setProcedures([]);
          setReferralDepartment('');
          setReferralDoctor('');
          setReferralDoctorId('');
          setReferralDate(getTodayIsoDate());
          setReferralNotes('');
          setCustomReferralDeptMode(false);
          setExternalReferralDocMode(false);
        }
        setShowHistoryPanel(false);
        setRepeatedNotice(null);
        setCustomMedName('');
        setCustomLabInput('');
        setCustomImgInput('');
        setCustomProcInput('');
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load master catalogs.');
        }
      } finally {
        if (!cancelled) setLoadingMasters(false);
      }
    };
    void loadResources();
    return () => {
      cancelled = true;
    };
  }, [open, effectiveRole, effectiveDoctorId, initialPatient, appointment, editingDraft, allDoctors]);

  // Load selected patient's complete previous clinical history across all clinic doctors
  useEffect(() => {
    if (!open || effectiveRole === 'receptionist' || !selectedPatientId) {
      setPastPrescriptions([]);
      setPastAppointments([]);
      return;
    }
    let cancelled = false;
    const loadPatientHistory = async () => {
      setLoadingHistory(true);
      try {
        const [rxHistory, aptHistory] = await Promise.all([
          fetchPatientClinicalHistory(effectiveRole, selectedPatientId),
          fetchAppointments(effectiveRole, { patientId: selectedPatientId, includeAllDoctors: true }),
        ]);
        if (!cancelled) {
          setPastPrescriptions(rxHistory.filter((r) => r.id !== editingDraft?.id));
          setPastAppointments(aptHistory);
        }
      } catch {
        if (!cancelled) {
          setPastPrescriptions([]);
          setPastAppointments([]);
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    };
    void loadPatientHistory();
    return () => {
      cancelled = true;
    };
  }, [open, effectiveRole, selectedPatientId, editingDraft?.id]);

  const filteredMasterMedicines = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    if (!q) return masterMedicines;
    return masterMedicines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.genericName.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [masterMedicines, medSearch]);

  const filteredMasterLabs = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    if (!q) return masterLabs;
    return masterLabs.filter(
      (l) => l.name.toLowerCase().includes(q) || l.category.toLowerCase().includes(q),
    );
  }, [masterLabs, testSearch]);

  const filteredMasterImaging = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    if (!q) return masterImaging;
    return masterImaging.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.modality.toLowerCase().includes(q) ||
        i.bodyPart.toLowerCase().includes(q),
    );
  }, [masterImaging, testSearch]);

  const filteredMasterProcedures = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    if (!q) return masterProcedures;
    return masterProcedures.filter(
      (p) => p.name.toLowerCase().includes(q) || p.department.toLowerCase().includes(q),
    );
  }, [masterProcedures, testSearch]);

  const clinicDepartments = useMemo(() => {
    const unique = new Set<string>();
    allDoctors.forEach((d) => {
      if (d.department && d.department.trim()) unique.add(d.department.trim());
    });
    return Array.from(unique);
  }, [allDoctors]);

  const otherStandardDepartments = useMemo(
    () =>
      STANDARD_REFERRAL_DEPARTMENTS.filter(
        (d) => !clinicDepartments.some((cd) => cd.toLowerCase() === d.toLowerCase()),
      ),
    [clinicDepartments],
  );

  const prioritizedReferralDoctors = useMemo(() => {
    const dept = referralDepartment.trim().toLowerCase();
    if (!dept) return allDoctors;
    const matching = allDoctors.filter(
      (d) =>
        (d.department || '').trim().toLowerCase() === dept ||
        (d.specialization || '').trim().toLowerCase() === dept ||
        (dept.length >= 3 && (d.department || '').trim().toLowerCase().includes(dept)),
    );
    const others = allDoctors.filter((d) => !matching.some((m) => m.uid === d.uid));
    return [...matching, ...others];
  }, [allDoctors, referralDepartment]);

  const referralQueuePreview = useMemo(() => {
    const hasTarget = Boolean(
      referralDoctorId || referralDepartment.trim() || referralDoctor.trim(),
    );
    if (!hasTarget) return null;
    const matchedDoc = referralDoctorId
      ? allDoctors.find((d) => d.uid === referralDoctorId)
      : undefined;
    let targetLabel = '';
    if (matchedDoc) {
      targetLabel = matchedDoc.department
        ? `${matchedDoc.displayName} (${matchedDoc.department})`
        : matchedDoc.displayName;
    } else if (externalReferralDocMode && referralDoctor.trim()) {
      targetLabel = referralDepartment.trim()
        ? `${referralDoctor.trim()} (${referralDepartment.trim()})`
        : referralDoctor.trim();
    } else if (referralDepartment.trim()) {
      const deptLower = referralDepartment.trim().toLowerCase();
      const singleDoc = allDoctors.filter(
        (d) =>
          (d.department || '').trim().toLowerCase() === deptLower ||
          (d.specialization || '').trim().toLowerCase() === deptLower,
      );
      if (singleDoc.length === 1) {
        targetLabel = `${singleDoc[0].displayName} (${referralDepartment.trim()})`;
      } else {
        targetLabel = `${referralDepartment.trim()} Department Queue`;
      }
    }
    const queueDate = referralDate || getTodayIsoDate();
    const queueStatus = queueDate === getTodayIsoDate() ? 'Checked-In' : 'Scheduled';
    return { targetLabel, queueDate, queueStatus };
  }, [referralDoctorId, referralDepartment, referralDoctor, externalReferralDocMode, allDoctors, referralDate]);

  if (!open || effectiveRole === 'receptionist') return null;

  const addMedicineRow = (nameOverride?: string) => {
    if (medicines.length >= FIELD_LIMITS.medicinesMaxCount) return;
    const rawName = (nameOverride ?? medPicker).trim();
    if (!rawName) return;
    const selectedMed = masterMedicines.find(
      (m) => m.name.toLowerCase() === rawName.toLowerCase(),
    );
    setMedicines((prev) => [
      ...prev,
      {
        name: rawName,
        dosage: selectedMed?.strength || '',
        frequency: 'Twice daily',
        duration: '5 days',
        instructions: 'After meals',
      },
    ]);
    if (nameOverride !== undefined) {
      setCustomMedName('');
    } else {
      setMedPicker('');
    }
  };

  const addCustomOrder = (
    rawValue: string,
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void,
    max: number,
  ) => {
    const val = rawValue.trim();
    if (!val || list.length >= max) return;
    if (!list.some((item) => item.toLowerCase() === val.toLowerCase())) {
      setList([...list, val]);
    }
    clearInput();
  };

  const updateMedicine = (index: number, field: keyof PrescriptionMedicineItem, value: string) => {
    setMedicines((prev) => prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)));
  };

  const removeMedicine = (index: number) => {
    setMedicines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const toggleItem = (list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, value: string, max: number) => {
    if (list.includes(value)) {
      setList(list.filter((v) => v !== value));
    } else if (list.length < max) {
      setList([...list, value]);
    }
  };

  const repeatPastMedicines = (pastRx: PrescriptionRecord) => {
    if (pastRx.medicines.length === 0) return;
    setMedicines((prev) => {
      const existingNames = new Set(prev.map((m) => m.name.trim().toLowerCase()));
      const additions = pastRx.medicines
        .filter((m) => !existingNames.has(m.name.trim().toLowerCase()))
        .map((m) => ({
          name: m.name,
          dosage: m.dosage,
          frequency: m.frequency,
          duration: m.duration,
          instructions: m.instructions || '',
        }));
      return [...prev, ...additions].slice(0, FIELD_LIMITS.medicinesMaxCount);
    });
    setRepeatedNotice(`Copied medicines from ${pastRx.rxNumber} (${pastRx.visitDate}).`);
  };

  const handleSave = async (targetStatus: PrescriptionStatus, printAfterSave = false) => {
    setError(null);
    const patient = patients.find((p) => p.id === selectedPatientId) || initialPatient;
    if (!patient) {
      setError('Select a patient record before saving.');
      return;
    }

    if (editingDraft && !isAdminRole(effectiveRole) && editingDraft.doctorId !== user.uid) {
      setError('Only the authoring doctor or an administrator can edit this draft prescription.');
      return;
    }

    setSubmitting(true);
    try {
      const doctorId = editingDraft?.doctorId || effectiveDoctorId;
      const doctorName = editingDraft?.doctorName || effectiveDoctorName;
      const linkedAppointmentId = appointment?.id || editingDraft?.appointmentId || '';
      const linkedAppointmentToken = appointment?.tokenNumber || editingDraft?.appointmentToken || '';
      const saved = await savePrescription(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Physician',
          role: effectiveRole,
        },
        patient,
        {
          existingId: editingDraft?.id,
          existingRxNumber: editingDraft?.rxNumber,
          doctorId,
          doctorName,
          status: targetStatus,
          chiefComplaint,
          diagnosis,
          clinicalNotes,
          medicines,
          labTests,
          imagingTests,
          procedures,
          referralDepartment,
          referralDoctor,
          referralDoctorId,
          referralDate,
          referralNotes,
          clinicDoctors: allDoctors,
          appointmentId: linkedAppointmentId,
          appointmentToken: linkedAppointmentToken,
          followUpDate,
          autoDispatch: clinicSettings.autoDispatchOnFinalize,
        },
      );
      onSaved();
      onClose();
      if (printAfterSave && onSavedAndPrint) {
        onSavedAndPrint(
          {
            id: saved.prescriptionId,
            rxNumber: saved.rxNumber,
            patientId: patient.id,
            patientUhid: patient.uhid,
            patientName: patient.fullName,
            doctorId,
            doctorName,
            status: targetStatus,
            visitDate: editingDraft?.visitDate || getTodayIsoDate(),
            chiefComplaint: chiefComplaint.trim(),
            diagnosis: diagnosis.trim(),
            clinicalNotes: clinicalNotes.trim(),
            medicines,
            labTests,
            imagingTests,
            procedures,
            referralDepartment: referralDepartment.trim(),
            referralDoctor: referralDoctor.trim(),
            referralDoctorId,
            referralNotes: referralNotes.trim(),
            referralAppointmentId: saved.referralAppointmentId,
            referralAppointmentToken: saved.referralAppointmentToken,
            appointmentId: linkedAppointmentId,
            appointmentToken: linkedAppointmentToken,
            followUpDate,
          },
          patient,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save prescription.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-6 flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingDraft ? `Resume Draft — ${editingDraft.rxNumber}` : 'Compose Clinical Prescription'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Prescribing Clinician: {editingDraft?.doctorName || effectiveDoctorName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close prescription composer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {loadingMasters ? (
            <div className="space-y-3">
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
              <div className="h-24 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : (
            <>
              {(appointment || editingDraft?.appointmentToken) && (
                <div className="px-3.5 py-2.5 bg-teal-50/70 border border-teal-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-teal-900">
                  <div className="flex items-center gap-2 font-medium">
                    <CalendarDays className="w-4 h-4 text-teal-700 shrink-0" />
                    <span className="font-mono">
                      {appointment?.tokenNumber || editingDraft?.appointmentToken}
                    </span>
                    {appointment && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {appointment.appointmentDate} ({appointment.timeSlot})
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{appointment.visitType}</span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] text-teal-700">
                    Appointment will auto-mark Completed on finalize
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rx-patient" className="block text-xs font-medium text-slate-700 mb-1">
                    Patient
                  </label>
                  <select
                    id="rx-patient"
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    disabled={Boolean(editingDraft || appointment)}
                    className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900"
                  >
                    {patients.length === 0 ? (
                      <option value="">No authorized patients available</option>
                    ) : (
                      patients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.uhid} — {p.fullName} ({p.age}y {p.gender})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="rx-followup" className="block text-xs font-medium text-slate-700 mb-1">
                    Follow-up Date (Optional)
                  </label>
                  <input
                    id="rx-followup"
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              {/* Integrated Doctor View: Patient Previous Clinical History */}
              {selectedPatientId && (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
                  <button
                    type="button"
                    onClick={() => setShowHistoryPanel((v) => !v)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <History className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>
                        Patient Previous Clinical History{' '}
                        {loadingHistory
                          ? '(Loading...)'
                          : `(${pastPrescriptions.length} past Rx · ${pastAppointments.length} appointment${pastAppointments.length === 1 ? '' : 's'})`}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 whitespace-nowrap">
                      {showHistoryPanel ? 'Hide History' : 'Check Previous History'}
                      {showHistoryPanel ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {showHistoryPanel && (
                    <div className="px-4 pb-4 pt-2 border-t border-slate-200 bg-white space-y-3 max-h-72 overflow-y-auto">
                      {repeatedNotice && (
                        <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                          {repeatedNotice}
                        </div>
                      )}
                      {loadingHistory ? (
                        <div className="h-16 bg-slate-100 rounded animate-pulse" />
                      ) : pastPrescriptions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          No previous prescriptions recorded for this patient yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200">
                          {pastPrescriptions.map((pastRx) => (
                            <div key={pastRx.id} className="py-3 first:pt-1 last:pb-1 space-y-1.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                                  <span className="font-mono font-semibold text-slate-900">
                                    {pastRx.visitDate}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-slate-700">{pastRx.rxNumber}</span>
                                  {pastRx.appointmentToken && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono text-teal-700">
                                        {pastRx.appointmentToken}
                                      </span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>{pastRx.doctorName}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  {pastRx.medicines.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => repeatPastMedicines(pastRx)}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded"
                                    >
                                      <CopyPlus className="w-3 h-3" />
                                      Repeat Medicines
                                    </button>
                                  )}
                                </div>
                              </div>

                              {(pastRx.chiefComplaint || pastRx.diagnosis) && (
                                <div className="text-slate-800">
                                  {pastRx.chiefComplaint && (
                                    <span>
                                      <span className="font-medium text-slate-600">C/O:</span>{' '}
                                      {pastRx.chiefComplaint}
                                    </span>
                                  )}
                                  {pastRx.chiefComplaint && pastRx.diagnosis && (
                                    <span className="mx-1.5 text-slate-300">·</span>
                                  )}
                                  {pastRx.diagnosis && (
                                    <span>
                                      <span className="font-medium text-slate-600">Dx:</span>{' '}
                                      {pastRx.diagnosis}
                                    </span>
                                  )}
                                </div>
                              )}

                              {pastRx.medicines.length > 0 && (
                                <div className="text-slate-700 space-y-0.5 pl-2 border-l border-slate-200">
                                  {pastRx.medicines.map((m, i) => (
                                    <div key={i}>
                                      <span className="font-medium text-slate-900">{m.name}</span>
                                      {[m.dosage, m.frequency, m.duration, m.instructions]
                                        .filter(Boolean)
                                        .length > 0 && (
                                        <span className="text-slate-500">
                                          {' '}
                                          —{' '}
                                          {[m.dosage, m.frequency, m.duration, m.instructions]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {(pastRx.labTests.length > 0 ||
                                pastRx.imagingTests.length > 0 ||
                                pastRx.procedures.length > 0) && (
                                <div className="text-slate-600">
                                  <span className="font-medium text-slate-700">Orders:</span>{' '}
                                  {[
                                    ...pastRx.labTests,
                                    ...pastRx.imagingTests,
                                    ...pastRx.procedures,
                                  ].join(' · ')}
                                </div>
                              )}

                              {(pastRx.referralDepartment || pastRx.referralDoctor) && (
                                <div className="text-indigo-700">
                                  <span className="font-medium">Referred to:</span>{' '}
                                  {[pastRx.referralDepartment, pastRx.referralDoctor]
                                    .filter(Boolean)
                                    .join(' — ')}
                                </div>
                              )}

                              {pastRx.clinicalNotes && (
                                <div className="text-slate-500">
                                  <span className="font-medium text-slate-700">Notes:</span>{' '}
                                  {pastRx.clinicalNotes}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rx-complaint" className="block text-xs font-medium text-slate-700 mb-1">
                    Chief Complaint
                  </label>
                  <input
                    id="rx-complaint"
                    type="text"
                    value={chiefComplaint}
                    onChange={(e) => setChiefComplaint(e.target.value)}
                    maxLength={FIELD_LIMITS.chiefComplaintMax}
                    placeholder="Presenting symptoms and duration"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="rx-diagnosis" className="block text-xs font-medium text-slate-700 mb-1">
                    Clinical Diagnosis
                  </label>
                  <input
                    id="rx-diagnosis"
                    type="text"
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    maxLength={FIELD_LIMITS.diagnosisMax}
                    placeholder="Primary clinical assessment"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              {/* Medicines Section */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800">
                    Prescribed Medicines ({medicines.length}/{FIELD_LIMITS.medicinesMaxCount})
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={medSearch}
                      onChange={(e) => setMedSearch(e.target.value)}
                      placeholder="Filter master list..."
                      aria-label="Filter medicines"
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 w-36"
                    />
                    <select
                      value={medPicker}
                      onChange={(e) => setMedPicker(e.target.value)}
                      aria-label="Select medicine from formulary"
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 max-w-xs"
                    >
                      <option value="">
                        Choose from Medicine Master ({filteredMasterMedicines.length})...
                      </option>
                      {filteredMasterMedicines.map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name} ({m.category})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => addMedicineRow()}
                      disabled={!medPicker}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>

                {/* Add Any Custom Medicine Apart From Master List */}
                <div className="flex items-center gap-2 bg-slate-50 border border-dashed border-slate-300 rounded-lg p-2">
                  <input
                    type="text"
                    value={customMedName}
                    onChange={(e) => setCustomMedName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customMedName.trim()) {
                        e.preventDefault();
                        addMedicineRow(customMedName);
                      }
                    }}
                    maxLength={120}
                    placeholder="Or type any custom medicine name not in Master List (e.g., Tab. Montair LC 10mg)..."
                    aria-label="Add custom medicine name"
                    className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={!customMedName.trim() || medicines.length >= FIELD_LIMITS.medicinesMaxCount}
                    onClick={() => addMedicineRow(customMedName)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-40 rounded-md whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Custom Medicine
                  </button>
                </div>

                {medicines.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No medicines added yet. Select from Medicine Master or type any custom medicine above.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {medicines.map((med, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                        <input
                          type="text"
                          value={med.name}
                          onChange={(e) => updateMedicine(idx, 'name', e.target.value)}
                          placeholder="Medicine name"
                          className="col-span-12 sm:col-span-4 px-2 py-1 text-xs font-medium bg-white border border-slate-200 rounded text-slate-900"
                        />
                        <input
                          type="text"
                          value={med.dosage}
                          onChange={(e) => updateMedicine(idx, 'dosage', e.target.value)}
                          placeholder="Dosage"
                          className="col-span-4 sm:col-span-2 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          value={med.frequency}
                          onChange={(e) => updateMedicine(idx, 'frequency', e.target.value)}
                          placeholder="Frequency"
                          className="col-span-4 sm:col-span-3 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          value={med.duration}
                          onChange={(e) => updateMedicine(idx, 'duration', e.target.value)}
                          placeholder="Duration"
                          className="col-span-3 sm:col-span-2 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                        />
                        <button
                          type="button"
                          onClick={() => removeMedicine(idx)}
                          className="col-span-1 p-1 text-slate-400 hover:text-red-600 justify-self-end"
                          aria-label="Remove medicine"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Investigations & Procedures Checklists + Custom Entry */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800">
                    Investigations &amp; Procedures
                  </div>
                  <input
                    type="search"
                    value={testSearch}
                    onChange={(e) => setTestSearch(e.target.value)}
                    placeholder="Filter lab tests, imaging, or procedures..."
                    aria-label="Filter investigations and procedures"
                    className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-800 w-60"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Laboratory Tests ({labTests.length})
                    </div>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customLabInput}
                        onChange={(e) => setCustomLabInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customLabInput.trim()) {
                            e.preventDefault();
                            addCustomOrder(customLabInput, labTests, setLabTests, () => setCustomLabInput(''), FIELD_LIMITS.labTestsMaxCount);
                          }
                        }}
                        placeholder="Add custom lab test..."
                        className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        disabled={!customLabInput.trim()}
                        onClick={() =>
                          addCustomOrder(customLabInput, labTests, setLabTests, () => setCustomLabInput(''), FIELD_LIMITS.labTestsMaxCount)
                        }
                        className="px-2 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    {labTests.filter((t) => !masterLabs.some((m) => m.name === t)).length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {labTests
                          .filter((t) => !masterLabs.some((m) => m.name === t))
                          .map((custom) => (
                            <button
                              key={custom}
                              type="button"
                              onClick={() => setLabTests((prev) => prev.filter((x) => x !== custom))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-teal-50 text-teal-800 border border-teal-200 rounded"
                            >
                              {custom} ×
                            </button>
                          ))}
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {filteredMasterLabs.map((lab) => (
                        <label key={lab.id} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={labTests.includes(lab.name)}
                            onChange={() => toggleItem(labTests, setLabTests, lab.name, FIELD_LIMITS.labTestsMaxCount)}
                            className="mt-0.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>{lab.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Imaging ({imagingTests.length})
                    </div>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customImgInput}
                        onChange={(e) => setCustomImgInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customImgInput.trim()) {
                            e.preventDefault();
                            addCustomOrder(customImgInput, imagingTests, setImagingTests, () => setCustomImgInput(''), FIELD_LIMITS.imagingTestsMaxCount);
                          }
                        }}
                        placeholder="Add custom imaging..."
                        className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        disabled={!customImgInput.trim()}
                        onClick={() =>
                          addCustomOrder(customImgInput, imagingTests, setImagingTests, () => setCustomImgInput(''), FIELD_LIMITS.imagingTestsMaxCount)
                        }
                        className="px-2 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    {imagingTests.filter((t) => !masterImaging.some((m) => m.name === t)).length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {imagingTests
                          .filter((t) => !masterImaging.some((m) => m.name === t))
                          .map((custom) => (
                            <button
                              key={custom}
                              type="button"
                              onClick={() => setImagingTests((prev) => prev.filter((x) => x !== custom))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-teal-50 text-teal-800 border border-teal-200 rounded"
                            >
                              {custom} ×
                            </button>
                          ))}
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {filteredMasterImaging.map((img) => (
                        <label key={img.id} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={imagingTests.includes(img.name)}
                            onChange={() => toggleItem(imagingTests, setImagingTests, img.name, FIELD_LIMITS.imagingTestsMaxCount)}
                            className="mt-0.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>{img.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Procedures ({procedures.length})
                    </div>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customProcInput}
                        onChange={(e) => setCustomProcInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customProcInput.trim()) {
                            e.preventDefault();
                            addCustomOrder(customProcInput, procedures, setProcedures, () => setCustomProcInput(''), FIELD_LIMITS.proceduresMaxCount);
                          }
                        }}
                        placeholder="Add custom procedure..."
                        className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        disabled={!customProcInput.trim()}
                        onClick={() =>
                          addCustomOrder(customProcInput, procedures, setProcedures, () => setCustomProcInput(''), FIELD_LIMITS.proceduresMaxCount)
                        }
                        className="px-2 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    {procedures.filter((t) => !masterProcedures.some((m) => m.name === t)).length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {procedures
                          .filter((t) => !masterProcedures.some((m) => m.name === t))
                          .map((custom) => (
                            <button
                              key={custom}
                              type="button"
                              onClick={() => setProcedures((prev) => prev.filter((x) => x !== custom))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-teal-50 text-teal-800 border border-teal-200 rounded"
                            >
                              {custom} ×
                            </button>
                          ))}
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {filteredMasterProcedures.map((proc) => (
                        <label key={proc.id} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={procedures.includes(proc.name)}
                            onChange={() => toggleItem(procedures, setProcedures, proc.name, FIELD_LIMITS.proceduresMaxCount)}
                            className="mt-0.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>{proc.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Specialist / Department Referral (Optional — Auto-Queues Appointment) */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Share2 className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Refer Patient to Department / Doctor (Optional)</span>
                  </div>
                  {(referralDepartment || referralDoctor || referralDoctorId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setReferralDepartment('');
                        setReferralDoctor('');
                        setReferralDoctorId('');
                        setReferralNotes('');
                        setCustomReferralDeptMode(false);
                        setExternalReferralDocMode(false);
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:text-red-600"
                    >
                      Clear Referral
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="rx-ref-doc" className="block text-xs font-medium text-slate-700 mb-1">
                      Referred Doctor
                    </label>
                    <select
                      id="rx-ref-doc"
                      value={externalReferralDocMode ? '__external__' : referralDoctorId}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__external__') {
                          setExternalReferralDocMode(true);
                          setReferralDoctorId('');
                          setReferralDoctor('');
                        } else if (!val) {
                          setExternalReferralDocMode(false);
                          setReferralDoctorId('');
                          setReferralDoctor('');
                        } else {
                          const docObj = allDoctors.find((d) => d.uid === val);
                          setExternalReferralDocMode(false);
                          setReferralDoctorId(val);
                          setReferralDoctor(docObj?.displayName || '');
                          if (docObj?.department) {
                            setReferralDepartment(docObj.department);
                            setCustomReferralDeptMode(false);
                          }
                        }
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      <option value="">Any Doctor / Dept Queue</option>
                      {prioritizedReferralDoctors.length > 0 && (
                        <optgroup label="Clinic Doctors">
                          {prioritizedReferralDoctors.map((docItem) => (
                            <option key={docItem.uid} value={docItem.uid}>
                              {docItem.displayName}
                              {docItem.department ? ` (${docItem.department})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="__external__">External Specialist (Enter Name)...</option>
                    </select>
                    {externalReferralDocMode && (
                      <input
                        type="text"
                        value={referralDoctor}
                        onChange={(e) => setReferralDoctor(e.target.value)}
                        maxLength={120}
                        placeholder="Enter external doctor name..."
                        aria-label="External specialist name"
                        className="mt-2 w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    )}
                  </div>

                  <div>
                    <label htmlFor="rx-ref-dept" className="block text-xs font-medium text-slate-700 mb-1">
                      Referred Department
                    </label>
                    <select
                      id="rx-ref-dept"
                      value={customReferralDeptMode ? '__custom__' : referralDepartment}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setCustomReferralDeptMode(true);
                          setReferralDepartment('');
                        } else {
                          setCustomReferralDeptMode(false);
                          setReferralDepartment(val);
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
                        {otherStandardDepartments.map((dept) => (
                          <option key={dept} value={dept}>
                            {dept}
                          </option>
                        ))}
                      </optgroup>
                      <option value="__custom__">Other / Custom Department...</option>
                    </select>
                    {customReferralDeptMode && (
                      <input
                        type="text"
                        value={referralDepartment}
                        onChange={(e) => setReferralDepartment(e.target.value)}
                        maxLength={100}
                        placeholder="Enter custom department name..."
                        aria-label="Custom department name"
                        className="mt-2 w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="rx-ref-date" className="text-xs font-medium text-slate-700">
                        Referral Queue Date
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
                      id="rx-ref-date"
                      type="date"
                      value={referralDate}
                      onChange={(e) => setReferralDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="rx-ref-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    Referral Reason / Clinical Summary
                  </label>
                  <input
                    id="rx-ref-notes"
                    type="text"
                    value={referralNotes}
                    onChange={(e) => setReferralNotes(e.target.value)}
                    maxLength={300}
                    placeholder="Reason for specialist evaluation or requested opinion..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>

                {referralQueuePreview && (
                  <div className="px-3.5 py-2.5 bg-indigo-50/80 border border-indigo-200 rounded-lg text-xs text-indigo-900 flex items-start gap-2">
                    <CalendarDays className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                    <span>
                      On save, this patient will automatically be queued in{' '}
                      <span className="font-semibold">{referralQueuePreview.targetLabel}</span>{' '}
                      Appointment Queue for{' '}
                      <span className="font-mono font-medium">{referralQueuePreview.queueDate}</span>{' '}
                      ({referralQueuePreview.queueStatus}).
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="rx-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Clinical Advice &amp; Notes
                </label>
                <textarea
                  id="rx-notes"
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  maxLength={FIELD_LIMITS.clinicalNotesMax}
                  placeholder="Dietary guidance, red-flag precautions, or follow-up instructions..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/60 space-y-2.5 shrink-0">
          <div className="text-[11px] text-slate-500">
            Prescribed medicines, lab tests, imaging studies, and procedures are automatically added to a{' '}
            <span className="font-medium text-slate-700">Draft Bill</span> in Bills &amp; Invoices for pricing and billing.
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
              {onOrderInvestigations && (
                <button
                  type="button"
                  disabled={submitting || loadingMasters}
                  onClick={() => {
                    const pat =
                      patients.find((p) => p.id === selectedPatientId) || initialPatient || null;
                    onOrderInvestigations({
                      patient: pat,
                      consultationId: editingDraft?.id || '',
                      rxNumber: editingDraft?.rxNumber || '',
                      appointmentId: appointment?.id || editingDraft?.appointmentId || '',
                      clinicalIndication: diagnosis || chiefComplaint || '',
                      labTestNames: labTests,
                      imagingTestNames: imagingTests,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  Order Lab / Imaging
                  {labTests.length + imagingTests.length > 0
                    ? ` (${labTests.length + imagingTests.length})`
                    : ''}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={submitting || loadingMasters}
                onClick={() => void handleSave('draft')}
                className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg"
              >
                Save as Draft
              </button>
              {onSavedAndPrint && (
                <button
                  type="button"
                  disabled={submitting || loadingMasters}
                  onClick={() => void handleSave('finalized', true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-60 rounded-lg"
                >
                  <Printer className="w-4 h-4" />
                  Finalize &amp; Print
                </button>
              )}
              <button
                type="button"
                disabled={submitting || loadingMasters}
                onClick={() => void handleSave('finalized')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'Finalizing...' : 'Finalize & Queue Dispatch'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Prescription History View (Strictly Admin & Doctor Only)
// =============================================================================

export function PrescriptionHistoryView({
  onNewPrescription,
  onResumeDraft,
  onPrintPrescription,
  onSendPrescription,
  refreshKey,
}: {
  onNewPrescription: () => void;
  onResumeDraft: (draft: PrescriptionRecord) => void;
  onPrintPrescription: (prescription: PrescriptionRecord) => void;
  onSendPrescription?: (prescription: PrescriptionRecord) => void;
  refreshKey: number;
}) {
  const { user, effectiveRole, effectiveDoctorId } = useAuth();
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PrescriptionStatus>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (!canAccessClinicalPrescriptions(effectiveRole)) return;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPrescriptions(effectiveRole, effectiveDoctorId);
      setPrescriptions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load prescriptions.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole, effectiveDoctorId]);

  useEffect(() => {
    void loadList();
  }, [loadList, refreshKey]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return prescriptions.filter((rx) => {
      if (statusFilter !== 'all' && rx.status !== statusFilter) return false;
      if (!q) return true;
      return (
        rx.rxNumber.toLowerCase().includes(q) ||
        rx.patientUhid.toLowerCase().includes(q) ||
        rx.patientName.toLowerCase().includes(q) ||
        rx.diagnosis.toLowerCase().includes(q) ||
        rx.doctorName.toLowerCase().includes(q)
      );
    });
  }, [prescriptions, searchTerm, statusFilter]);

  if (!canAccessClinicalPrescriptions(effectiveRole)) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Clinical Access Restricted</h2>
        <p className="mt-1 text-sm text-slate-600">
          Your active role does not have clinical prescription permissions. Use the Dispatch Queue or Investigation Portal for authorized workflows.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Prescription History
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {effectiveRole === 'doctor'
              ? 'Clinical prescriptions authored under your doctor credentials.'
              : 'Clinic-wide finalized prescriptions and pending clinical drafts.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onNewPrescription}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          New Prescription
        </button>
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
              placeholder="Search Rx #, UHID, patient, diagnosis..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'finalized', 'draft'] as const).map((st) => (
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
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No prescriptions match your filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((rx) => {
              const isOpen = expandedId === rx.id;
              return (
                <div key={rx.id} className="p-5 hover:bg-slate-50/40">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-medium text-slate-900">{rx.rxNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{rx.visitDate}</span>
                        {rx.appointmentToken && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-teal-700">Apt: {rx.appointmentToken}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={rx.status === 'finalized' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                          {rx.status === 'finalized' ? 'Finalized' : 'Draft'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{rx.doctorName}</span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">
                        {rx.patientName}{' '}
                        <span className="font-mono font-normal text-xs text-slate-500">({rx.patientUhid})</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {rx.diagnosis || rx.chiefComplaint || 'Clinical prescription'}
                        {(rx.referralDepartment || rx.referralDoctor) && (
                          <span className="ml-2 text-indigo-700 font-medium">
                            · Referred to {[rx.referralDepartment, rx.referralDoctor].filter(Boolean).join(' — ')}
                            {rx.referralAppointmentToken && (
                              <span className="font-mono text-indigo-600">
                                {' '}
                                (Queued: {rx.referralAppointmentToken})
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      {onSendPrescription && (
                        <button
                          type="button"
                          onClick={() => onSendPrescription(rx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Send / Share
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onPrintPrescription(rx)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-600" />
                        Print
                      </button>
                      {rx.status === 'draft' &&
                        (isAdminRole(effectiveRole) || rx.doctorId === user.uid) && (
                        <button
                          type="button"
                          onClick={() => onResumeDraft(rx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg"
                        >
                          <FilePenLine className="w-3.5 h-3.5" />
                          Resume Draft
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : rx.id)}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                      >
                        {isOpen ? 'Hide Clinical Details' : 'View Clinical Details'}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700">
                      <div className="space-y-2">
                        <div>
                          <span className="font-semibold text-slate-900">Chief Complaint:</span>{' '}
                          {rx.chiefComplaint || '—'}
                        </div>
                        <div>
                          <span className="font-semibold text-slate-900">Clinical Notes:</span>{' '}
                          {rx.clinicalNotes || '—'}
                        </div>
                        {(rx.referralDepartment || rx.referralDoctor || rx.referralNotes) && (
                          <div>
                            <span className="font-semibold text-slate-900">Referral:</span>{' '}
                            {[
                              rx.referralDepartment ? `Dept: ${rx.referralDepartment}` : '',
                              rx.referralDoctor ? `Dr: ${rx.referralDoctor}` : '',
                              rx.referralAppointmentToken ? `Queue Token: ${rx.referralAppointmentToken}` : '',
                              rx.referralNotes ? `(${rx.referralNotes})` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        <div>
                          <span className="font-semibold text-slate-900">Follow-up:</span>{' '}
                          <span className="font-mono">{rx.followUpDate || 'Not scheduled'}</span>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <div className="font-semibold text-slate-900 mb-1">Medicines ({rx.medicines.length})</div>
                          {rx.medicines.length === 0 ? (
                            <span className="text-slate-500">None</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {rx.medicines.map((m, i) => (
                                <li key={i}>
                                  {m.name} — {m.dosage} · {m.frequency} · {m.duration}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        {(rx.labTests.length > 0 || rx.imagingTests.length > 0 || rx.procedures.length > 0) && (
                          <div>
                            <div className="font-semibold text-slate-900 mb-1">Investigations &amp; Procedures</div>
                            <p className="text-slate-600">
                              {[...rx.labTests, ...rx.imagingTests, ...rx.procedures].join(' · ')}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
