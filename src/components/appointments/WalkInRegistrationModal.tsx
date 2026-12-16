import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Siren,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  checkDuplicateAppointment,
  computeEstimatedWaitMinutes,
  createAppointment,
  createPatient,
  fetchAllClinicPatients,
  findScheduleConflict,
  formatCurrentTimeLabel,
  getDoctorDailyCapacity,
} from '../../lib/clinicService';
import {
  getTodayIsoDate,
  type AppointmentRecord,
  type GenderOption,
  type PatientRecord,
  type ScheduleBlockRecord,
} from '../../types/clinic';

interface WalkInRegistrationModalProps {
  open: boolean;
  mode: 'walkin' | 'emergency';
  existingAppointments: AppointmentRecord[];
  scheduleBlocks: ScheduleBlockRecord[];
  onClose: () => void;
  onRegistered: (appointment: AppointmentRecord, patient: PatientRecord) => void;
}

export function WalkInRegistrationModal({
  open,
  mode,
  existingAppointments,
  scheduleBlocks,
  onClose,
  onRegistered,
}: WalkInRegistrationModalProps) {
  const {
    user,
    effectiveRole,
    effectiveDoctorId,
    effectiveDoctorName,
    allDoctors,
    staffProfile,
    clinicSettings,
  } = useAuth();

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loadingPatients, setLoadingPatients] = useState(false);
  const [patientMode, setPatientMode] = useState<'new' | 'existing'>('new');
  const [existingSearch, setExistingSearch] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState('');

  // New patient fields (no fields mandatory)
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<GenderOption>('Female');

  // Visit & Queue fields
  const [doctorId, setDoctorId] = useState('');
  const [department, setDepartment] = useState('');
  const [reason, setReason] = useState('');
  const [placeOnWaitlist, setPlaceOnWaitlist] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEmergency = mode === 'emergency';
  const today = getTodayIsoDate();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setPatientMode('new');
    setExistingSearch('');
    setSelectedExistingId('');
    setFullName('');
    setMobile('');
    setAge('');
    setGender('Female');
    setReason('');
    setPlaceOnWaitlist(false);

    const defaultDocId =
      effectiveRole === 'doctor' ? effectiveDoctorId : allDoctors[0]?.uid || user.uid;
    const docObj = allDoctors.find((d) => d.uid === defaultDocId);
    setDoctorId(defaultDocId);
    setDepartment(docObj?.department || '');

    const load = async () => {
      setLoadingPatients(true);
      try {
        const list = await fetchAllClinicPatients(effectiveRole);
        if (!cancelled) {
          setPatients(list);
          if (list.length > 0) setSelectedExistingId(list[0].id);
        }
      } catch {
        if (!cancelled) setPatients([]);
      } finally {
        if (!cancelled) setLoadingPatients(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, mode, effectiveRole, effectiveDoctorId, allDoctors, user.uid]);

  const resolvedDoctorId = effectiveRole === 'doctor' ? effectiveDoctorId : doctorId || user.uid;
  const resolvedDoctor = useMemo(
    () => allDoctors.find((d) => d.uid === resolvedDoctorId),
    [allDoctors, resolvedDoctorId],
  );

  // Live duplicate patient warning when typing new walk-in details
  const possibleExistingPatients = useMemo(() => {
    if (patientMode !== 'new') return [];
    const cleanPhone = mobile.replace(/\D/g, '');
    const cleanName = fullName.trim().toLowerCase();
    if (cleanPhone.length < 6 && cleanName.length < 3) return [];
    return patients
      .filter((p) => {
        const pPhone = (p.mobile || '').replace(/\D/g, '');
        if (cleanPhone.length >= 6 && pPhone.includes(cleanPhone)) return true;
        if (cleanName.length >= 3 && p.fullName.toLowerCase().includes(cleanName)) return true;
        return false;
      })
      .slice(0, 3);
  }, [patientMode, mobile, fullName, patients]);

  const filteredExistingPatients = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.uhid.toLowerCase().includes(q) ||
        p.mobile.toLowerCase().includes(q),
    );
  }, [patients, existingSearch]);

  const scheduleConflict = useMemo(
    () => findScheduleConflict(scheduleBlocks, resolvedDoctorId, today),
    [scheduleBlocks, resolvedDoctorId, today],
  );

  const capacity = useMemo(
    () =>
      getDoctorDailyCapacity(
        existingAppointments,
        resolvedDoctorId,
        today,
        resolvedDoctor?.dailyAppointmentLimit,
        clinicSettings.defaultDailyAppointmentLimit ?? 30,
      ),
    [existingAppointments, resolvedDoctorId, today, resolvedDoctor, clinicSettings.defaultDailyAppointmentLimit],
  );

  const duplicateAptCheck = useMemo(() => {
    if (patientMode !== 'existing' || !selectedExistingId) return null;
    return checkDuplicateAppointment(existingAppointments, {
      patientId: selectedExistingId,
      doctorId: resolvedDoctorId,
      appointmentDate: today,
      timeSlot: isEmergency ? 'Emergency' : 'Walk-in',
    });
  }, [patientMode, selectedExistingId, existingAppointments, resolvedDoctorId, today, isEmergency]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (
      !isEmergency &&
      patientMode === 'existing' &&
      duplicateAptCheck?.sameDayDoctorDuplicate
    ) {
      setError(
        `This patient already has an active appointment (${duplicateAptCheck.sameDayDoctorDuplicate.tokenNumber}) with this doctor today. Escalate to Emergency if urgent.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const actor = {
        uid: user.uid,
        name: staffProfile?.displayName || user.displayName || 'Staff',
        role: effectiveRole,
      };
      const resolvedDoctorName =
        effectiveRole === 'doctor'
          ? effectiveDoctorName
          : resolvedDoctor?.displayName || 'Clinic Physician';
      const resolvedDept = department.trim() || resolvedDoctor?.department || '';

      let patientRecord: PatientRecord | null = null;
      if (patientMode === 'existing') {
        patientRecord = patients.find((p) => p.id === selectedExistingId) || null;
        if (!patientRecord) {
          setError('Please select an existing patient or switch to New Patient.');
          setSubmitting(false);
          return;
        }
      } else {
        patientRecord = await createPatient(actor, {
          uhid: '',
          fullName: fullName.trim() || (isEmergency ? 'Emergency Walk-in' : 'Walk-in Patient'),
          mobile: mobile.trim(),
          age: parseInt(age, 10) || 0,
          gender,
          assignedDoctorId: effectiveRole === 'doctor' ? user.uid : resolvedDoctorId,
          assignedDoctorName: resolvedDoctorName,
        });
      }

      const shouldWaitlist = !isEmergency && (placeOnWaitlist || capacity.isFull);
      const tempAptStub: AppointmentRecord = {
        id: 'pending',
        tokenNumber: 'ZZZ-999',
        patientId: patientRecord.id,
        patientUhid: patientRecord.uhid,
        patientName: patientRecord.fullName,
        patientMobile: patientRecord.mobile,
        doctorId: resolvedDoctorId,
        doctorName: resolvedDoctorName,
        department: resolvedDept,
        appointmentDate: today,
        timeSlot: isEmergency ? 'Emergency' : 'Walk-in',
        visitType: isEmergency ? 'Emergency' : 'Walk-in',
        status: shouldWaitlist ? 'waitlisted' : 'checked-in',
        priority: isEmergency ? 'emergency' : 'normal',
        reason: reason.trim(),
        prescriptionId: '',
        rxNumber: '',
        createdBy: actor.uid,
        createdAt: null,
        updatedAt: null,
      };
      const estimatedWait = isEmergency
        ? 0
        : computeEstimatedWaitMinutes(
            [...existingAppointments, tempAptStub],
            tempAptStub,
            clinicSettings.avgConsultationMinutes ?? 15,
          );

      const createdApt = await createAppointment(actor, patientRecord, {
        doctorId: resolvedDoctorId,
        doctorName: resolvedDoctorName,
        department: resolvedDept,
        appointmentDate: today,
        timeSlot: isEmergency ? 'Emergency' : 'Walk-in',
        visitType: isEmergency ? 'Emergency' : 'Walk-in',
        status: shouldWaitlist ? 'waitlisted' : 'checked-in',
        priority: isEmergency ? 'emergency' : 'normal',
        isWalkIn: true,
        checkedInAt: shouldWaitlist ? '' : formatCurrentTimeLabel(),
        estimatedWaitMinutes: estimatedWait,
        autoConfirm: clinicSettings.autoConfirmAppointments !== false,
        reason: reason.trim() || (isEmergency ? 'Emergency Priority Triage' : 'Walk-in OPD Visit'),
        existingAppointments,
      });

      onRegistered(createdApt, patientRecord);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register walk-in patient.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl my-6 overflow-hidden">
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${
            isEmergency ? 'bg-red-50/70 border-red-200' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isEmergency ? (
              <Siren className="w-5 h-5 text-red-700 shrink-0" />
            ) : (
              <UserPlus className="w-5 h-5 text-teal-700 shrink-0" />
            )}
            <div>
              <h2 className={`text-base font-semibold ${isEmergency ? 'text-red-900' : 'text-slate-900'}`}>
                {isEmergency
                  ? 'Emergency Appointment Booking'
                  : 'Walk-In Patient Registration & Check-In'}
              </h2>
              <p className={`text-xs mt-0.5 ${isEmergency ? 'text-red-700' : 'text-slate-500'}`}>
                {isEmergency
                  ? 'Assigns immediate EMG token, bypasses daily cap, and moves to top of queue.'
                  : 'Creates UHID and immediately issues a checked-in WLK token for today.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close walk-in modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* New vs Existing Patient Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setPatientMode('new')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                patientMode === 'new'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              New Patient (Instant UHID)
            </button>
            <button
              type="button"
              onClick={() => setPatientMode('existing')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                patientMode === 'existing'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Existing Patient ({patients.length})
            </button>
          </div>

          {patientMode === 'new' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="wlk-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Patient Full Name
                  </label>
                  <input
                    id="wlk-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    maxLength={100}
                    placeholder={isEmergency ? 'e.g., Unknown / Patient Name' : 'e.g., Priya Nair'}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="wlk-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <input
                    id="wlk-mobile"
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    maxLength={24}
                    placeholder="e.g., 9876543210"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="wlk-age" className="block text-xs font-medium text-slate-700 mb-1">
                    Age (Years)
                  </label>
                  <input
                    id="wlk-age"
                    type="number"
                    min={0}
                    max={130}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="e.g., 38"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="wlk-gender" className="block text-xs font-medium text-slate-700 mb-1">
                    Gender
                  </label>
                  <select
                    id="wlk-gender"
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

              {possibleExistingPatients.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1.5">
                  <div className="font-semibold">Possible existing patient match found:</div>
                  {possibleExistingPatients.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-mono font-semibold">{p.uhid}</span> · {p.fullName}
                        {p.mobile ? ` · ${p.mobile}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExistingId(p.id);
                          setPatientMode('existing');
                        }}
                        className="text-teal-800 font-semibold hover:underline shrink-0"
                      >
                        Use Existing
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="search"
                value={existingSearch}
                onChange={(e) => setExistingSearch(e.target.value)}
                placeholder="Search existing patient by name, UHID, or mobile..."
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              />
              <select
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                disabled={loadingPatients}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {filteredExistingPatients.length === 0 ? (
                  <option value="">No patients found</option>
                ) : (
                  filteredExistingPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.uhid} — {p.fullName} ({p.age}y {p.gender}
                      {p.mobile ? ` · ${p.mobile}` : ''})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {/* Doctor & Department */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wlk-doc" className="block text-xs font-medium text-slate-700 mb-1">
                Consulting Physician
              </label>
              {effectiveRole === 'doctor' ? (
                <input
                  id="wlk-doc"
                  type="text"
                  value={effectiveDoctorName}
                  disabled
                  className="w-full px-3 py-2 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                />
              ) : (
                <select
                  id="wlk-doc"
                  value={doctorId}
                  onChange={(e) => {
                    setDoctorId(e.target.value);
                    const docObj = allDoctors.find((d) => d.uid === e.target.value);
                    if (docObj?.department) setDepartment(docObj.department);
                  }}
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
              <label htmlFor="wlk-dept" className="block text-xs font-medium text-slate-700 mb-1">
                Department
              </label>
              <input
                id="wlk-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                maxLength={100}
                placeholder="e.g., General Medicine"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wlk-reason" className="block text-xs font-medium text-slate-700 mb-1">
              {isEmergency ? 'Emergency Triage Note / Presenting Complaint' : 'Visit Reason / Chief Complaint'}
            </label>
            <input
              id="wlk-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              placeholder={
                isEmergency
                  ? 'e.g., Acute chest discomfort, high fever 104°F, severe breathlessness...'
                  : 'e.g., Fever, routine check-up, dressing...'
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
            />
          </div>

          {/* Live Capacity & Leave Status */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span>Today&apos;s doctor queue load</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {capacity.bookedCount} / {capacity.limit} booked
              </span>
            </div>
            {scheduleConflict && (
              <div className="flex items-start gap-1.5 text-amber-800">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {scheduleConflict.blockType === 'clinic-holiday' ? 'Clinic Holiday' : 'Doctor on Leave'}:{' '}
                  {scheduleConflict.title}
                  {isEmergency ? ' (Emergency override permitted)' : ''}
                </span>
              </div>
            )}
            {capacity.isFull && !isEmergency && (
              <label className="flex items-center gap-2 text-purple-800 font-medium pt-1">
                <input
                  type="checkbox"
                  checked={placeOnWaitlist || capacity.isFull}
                  onChange={(e) => setPlaceOnWaitlist(e.target.checked)}
                  className="rounded border-purple-300"
                />
                Daily limit reached — place walk-in on Waiting List (WL token)
              </label>
            )}
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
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
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-60 ${
                isEmergency
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              {isEmergency ? <Siren className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {submitting
                ? 'Booking...'
                : isEmergency
                  ? 'Book Emergency Now'
                  : capacity.isFull
                    ? 'Register & Add to Waitlist'
                    : 'Register & Check In'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
