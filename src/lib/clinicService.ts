import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  adminChangeStaffPasswordWithCurrent,
  db,
  handleFirestoreError,
  isRealEmailAddress,
  isValidLoginId,
  normalizeLoginId,
  OperationType,
  provisionStaffPasswordAccount,
  sendUserPasswordResetEmail,
} from './firebase';
import {
  ESSENTIAL_IMAGING,
  ESSENTIAL_LAB_TESTS,
  ESSENTIAL_MEDICINES,
  ESSENTIAL_PROCEDURES,
} from './essentialCatalogData';
import { isAdminRole, isLabRole } from './rbac';
import {
  FIELD_LIMITS,
  getOffsetIsoDate,
  getTodayIsoDate,
  PATTERNS,
  type AppointmentPriority,
  type AppointmentRecord,
  type AppointmentStatus,
  type AppointmentVisitType,
  type AuditLogRecord,
  type AuthMethod,
  type BillLineItem,
  type BillRecord,
  type ClinicSettingsRecord,
  type CommunicationChannel,
  type ConfirmationStatus,
  type DispatchStatus,
  type DocumentTemplateConfig,
  type DocumentTemplatePreset,
  type DocumentTemplateType,
  type GenderOption,
  type ItemPriceCategory,
  type ItemPriceRecord,
  type MasterImagingRecord,
  type MasterLabTestRecord,
  type MasterMedicineRecord,
  type MasterProcedureRecord,
  type PaperSizeOption,
  type PatientRecord,
  type PaymentMethod,
  type PaymentStatus,
  type PrescriptionDispatchRecord,
  type PrescriptionMedicineItem,
  type PrescriptionRecord,
  type PrescriptionStatus,
  type RecurrenceRule,
  type ScheduleBlockRecord,
  type ScheduleBlockType,
  type StaffPrivateRecord,
  type StaffRoleRecord,
  type UserRole,
} from '../types/clinic';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'dasabhishek440@gmail.com';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, FIELD_LIMITS.idMax);
  return cleaned || `id_${Date.now()}`;
}

export function generateSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now().toString(36)}_${rand}`);
}

function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function normalizeCode(val: string, maxLen: number = FIELD_LIMITS.codeMax): string {
  return val
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
}

export function generateNextUhid(prefix: string, existingPatients: PatientRecord[]): string {
  const safePrefix = (prefix || 'CSS').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CSS';
  const year = new Date().getFullYear();
  const base = `${safePrefix}-${year}-`;
  let maxSeq = 0;
  for (const p of existingPatients) {
    if (p.uhid.startsWith(base)) {
      const num = parseInt(p.uhid.slice(base.length), 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  const existingSet = new Set(existingPatients.map((p) => p.uhid));
  let candidate = `${base}${String(maxSeq + 1).padStart(4, '0')}`;
  let bump = 2;
  while (existingSet.has(candidate)) {
    candidate = `${base}${String(maxSeq + bump).padStart(4, '0')}`;
    bump += 1;
  }
  return candidate;
}

export function generateRxNumber(): string {
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(10000 + Math.random() * 89999));
  return `RX-${year}-${suffix}`;
}

/**
 * Duplicate Patient Detection: checks exact mobile match, normalized mobile match,
 * or exact full-name + age/gender match.
 */
export function findDuplicatePatients(
  patients: PatientRecord[],
  fullName: string,
  mobile: string,
  excludePatientId?: string,
): { exactMobile: PatientRecord[]; nameMatch: PatientRecord[] } {
  const normMobile = mobile.replace(/\D/g, '');
  const normName = fullName.trim().toLowerCase();

  const exactMobile: PatientRecord[] = [];
  const nameMatch: PatientRecord[] = [];

  for (const p of patients) {
    if (excludePatientId && p.id === excludePatientId) continue;
    const pMobile = p.mobile.replace(/\D/g, '');
    const pName = p.fullName.trim().toLowerCase();
    if (normMobile.length >= 7 && pMobile === normMobile) {
      exactMobile.push(p);
    } else if (normName.length >= 3 && pName === normName) {
      nameMatch.push(p);
    }
  }
  return { exactMobile, nameMatch };
}

// =============================================================================
// Auth & Staff Profile Resolution
// =============================================================================

export async function resolveUserAccess(user: User): Promise<{
  actualRole: UserRole | null;
  staffProfile: StaffRoleRecord | null;
  isBootstrappedAdmin: boolean;
}> {
  const isBootstrappedAdmin =
    Boolean(user.emailVerified) &&
    (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  try {
    const [adminSnap, staffSnap] = await Promise.all([
      getDoc(doc(db, 'admins', user.uid)),
      getDoc(doc(db, 'staffRoles', user.uid)),
    ]);

    const staffProfile = staffSnap.exists()
      ? ({ id: staffSnap.id, ...staffSnap.data() } as StaffRoleRecord)
      : null;

    if (isBootstrappedAdmin || adminSnap.exists()) {
      return {
        actualRole: 'admin',
        staffProfile,
        isBootstrappedAdmin,
      };
    }

    if (staffProfile && staffProfile.active) {
      return {
        actualRole: staffProfile.role,
        staffProfile,
        isBootstrappedAdmin: false,
      };
    }

    return {
      actualRole: null,
      staffProfile,
      isBootstrappedAdmin: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `staffRoles/${user.uid}`);
  }
}

export async function ensureBootstrappedAdminProfile(user: User): Promise<StaffRoleRecord> {
  const ref = doc(db, 'staffRoles', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() } as StaffRoleRecord;
    }
    const batch = writeBatch(db);
    const displayName = clampStr(user.displayName || 'Clinic Administrator', FIELD_LIMITS.displayNameMax);
    const payload = {
      uid: user.uid,
      displayName: displayName.length >= 2 ? displayName : 'Clinic Admin',
      role: 'admin' as const,
      specialization: 'Clinical Operations',
      department: 'Administration',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(ref, payload);
    batch.set(doc(db, 'admins', user.uid), {
      uid: user.uid,
      grantedBy: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'staffPrivate', user.uid), {
      uid: user.uid,
      email: clampStr(user.email || '', FIELD_LIMITS.emailMax),
      mobile: '',
      licenseNumber: 'ADMIN-001',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      id: user.uid,
      uid: user.uid,
      displayName: payload.displayName,
      role: 'admin',
      specialization: payload.specialization,
      department: payload.department,
      active: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `staffRoles/${user.uid}`);
  }
}

// =============================================================================
// Audit Logging (Append-Only)
// =============================================================================

export async function recordAuditLog(params: {
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
}): Promise<void> {
  const logId = generateSafeDocId('log');
  const path = `auditLogs/${logId}`;
  try {
    const safeActorName = clampStr(params.actorName || '', FIELD_LIMITS.displayNameMax);
    await setDoc(doc(db, 'auditLogs', logId), {
      actorId: sanitizeId(params.actorId),
      actorName: safeActorName.length >= 2 ? safeActorName : 'Staff Member',
      actorRole: params.actorRole,
      action: clampStr(params.action, 64),
      resourceType: clampStr(params.resourceType, 64),
      resourceId: clampStr(params.resourceId, 128),
      summary: clampStr(params.summary, FIELD_LIMITS.summaryMax),
      eventDate: getTodayIsoDate(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// =============================================================================
// Clinic Settings
// =============================================================================

export const DEFAULT_CLINIC_SETTINGS: Omit<ClinicSettingsRecord, 'id' | 'updatedBy'> = {
  clinicName: 'Clinic Script Studio',
  clinicCode: 'CSS-MAIN',
  uhidPrefix: 'CSS',
  address: '240 Meridian Health Plaza, Suite 400',
  phone: '+1 555-014-8820',
  email: 'desk@clinicscriptstudio.org',
  whatsappEnabled: true,
  smsEnabled: true,
  emailEnabled: true,
  autoDispatchOnFinalize: true,
  senderLabel: 'Clinic Script Studio',
  defaultDailyAppointmentLimit: 30,
  avgConsultationMinutes: 15,
  defaultConsultationFee: 500,
  autoConfirmAppointments: true,
  autoGenerateInvoiceOnCheckout: true,
};

export async function fetchClinicSettings(): Promise<ClinicSettingsRecord> {
  const path = 'clinicSettings/general';
  try {
    const snap = await getDoc(doc(db, 'clinicSettings', 'general'));
    if (snap.exists()) {
      return {
        ...DEFAULT_CLINIC_SETTINGS,
        id: snap.id,
        ...snap.data(),
      } as ClinicSettingsRecord;
    }
    return {
      id: 'general',
      ...DEFAULT_CLINIC_SETTINGS,
      updatedBy: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveClinicSettings(
  actor: { uid: string; name: string; role: UserRole },
  input: Omit<ClinicSettingsRecord, 'id' | 'updatedBy' | 'updatedAt'>,
): Promise<ClinicSettingsRecord> {
  const path = 'clinicSettings/general';
  const clinicCode = normalizeCode(input.clinicCode, 16) || 'CSS-MAIN';
  const uhidPrefix =
    input.uhidPrefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'CSS';

  const payload = {
    clinicName: clampStr(input.clinicName, FIELD_LIMITS.clinicNameMax) || 'Clinic Script Studio',
    clinicCode,
    uhidPrefix,
    address: clampStr(input.address, FIELD_LIMITS.addressMax),
    phone: clampStr(input.phone, 24),
    email: clampStr(input.email, FIELD_LIMITS.emailMax),
    whatsappEnabled: Boolean(input.whatsappEnabled),
    smsEnabled: Boolean(input.smsEnabled),
    emailEnabled: Boolean(input.emailEnabled),
    autoDispatchOnFinalize: Boolean(input.autoDispatchOnFinalize),
    senderLabel: clampStr(input.senderLabel, 64) || 'Clinic Script Studio',
    defaultDailyAppointmentLimit: Math.round(
      clampNumber(Number(input.defaultDailyAppointmentLimit ?? 30), 1, 300, 30),
    ),
    avgConsultationMinutes: Math.round(
      clampNumber(Number(input.avgConsultationMinutes ?? 15), 5, 120, 15),
    ),
    defaultConsultationFee:
      Math.round(clampNumber(Number(input.defaultConsultationFee ?? 500), 0, 100000, 500) * 100) /
      100,
    autoConfirmAppointments:
      input.autoConfirmAppointments !== undefined ? Boolean(input.autoConfirmAppointments) : true,
    autoGenerateInvoiceOnCheckout:
      input.autoGenerateInvoiceOnCheckout !== undefined
        ? Boolean(input.autoGenerateInvoiceOnCheckout)
        : true,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'clinicSettings', 'general');
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'SETTINGS_UPDATED',
      resourceType: 'clinicSettings',
      resourceId: 'general',
      summary: `Updated clinic, scheduling & billing settings (${payload.clinicName})`,
    });
    return { id: 'general', ...payload, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =============================================================================
// Role-Scoped Readers (100% Real Firestore Queries)
// =============================================================================

export async function fetchStaffRoles(role: UserRole): Promise<StaffRoleRecord[]> {
  const path = 'staffRoles';
  try {
    const constraints: QueryConstraint[] = isAdminRole(role)
      ? [limit(200)]
      : [where('active', '==', true), limit(200)];
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as StaffRoleRecord)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStaffPrivateAdmin(): Promise<StaffPrivateRecord[]> {
  const path = 'staffPrivate';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as StaffPrivateRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPatients(
  role: UserRole,
  effectiveDoctorId?: string,
): Promise<PatientRecord[]> {
  const path = 'patients';
  try {
    let q;
    if (isAdminRole(role)) {
      q = query(collection(db, path), limit(300));
    } else if (role === 'doctor' && effectiveDoctorId) {
      q = query(
        collection(db, path),
        where('assignedDoctorId', '==', effectiveDoctorId),
        limit(300),
      );
    } else {
      // Receptionist query strictly satisfies Firestore list rule
      q = query(
        collection(db, path),
        where('status', 'in', ['active', 'inactive']),
        limit(300),
      );
    }
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PatientRecord)
      .sort((a, b) => b.registrationDate.localeCompare(a.registrationDate) || b.uhid.localeCompare(a.uhid));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPatientById(patientId: string): Promise<PatientRecord | null> {
  const cleanId = sanitizeId(patientId);
  const path = `patients/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'patients', cleanId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as PatientRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAllClinicPatients(role: UserRole): Promise<PatientRecord[]> {
  const path = 'patients';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(300))
      : query(collection(db, path), where('status', 'in', ['active', 'inactive']), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PatientRecord)
      .sort((a, b) => b.registrationDate.localeCompare(a.registrationDate) || b.uhid.localeCompare(a.uhid));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * STRICTLY clinical: Only Admin or Doctor may invoke.
 * Receptionist code paths MUST NEVER call this function.
 */
export async function fetchPrescriptions(
  role: UserRole,
  effectiveDoctorId?: string,
): Promise<PrescriptionRecord[]> {
  if (!isAdminRole(role) && role !== 'doctor') return [];
  const path = 'prescriptions';
  try {
    const q =
      role === 'doctor' && effectiveDoctorId
        ? query(collection(db, path), where('doctorId', '==', effectiveDoctorId), limit(300))
        : query(collection(db, path), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PrescriptionRecord)
      .sort((a, b) => b.visitDate.localeCompare(a.visitDate) || b.rxNumber.localeCompare(a.rxNumber));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Fetches a patient's complete longitudinal clinical prescription history across all clinic doctors.
 * STRICTLY clinical: Only Admin, Doctor, or the Patient themselves (for finalized scripts) may invoke.
 */
export async function fetchPatientClinicalHistory(
  role: UserRole,
  patientId: string,
): Promise<PrescriptionRecord[]> {
  if (!isAdminRole(role) && role !== 'doctor' && role !== 'patient') return [];
  const cleanPatientId = sanitizeId(patientId);
  const path = 'prescriptions';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(300))
      : role === 'patient'
        ? query(collection(db, path), where('patientId', '==', cleanPatientId), limit(150))
        : query(collection(db, path), where('status', 'in', ['draft', 'finalized']), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PrescriptionRecord)
      .filter((rx) => rx.patientId === cleanPatientId && (role !== 'patient' || rx.status === 'finalized'))
      .sort((a, b) => {
        const dateCmp = b.visitDate.localeCompare(a.visitDate);
        if (dateCmp !== 0) return dateCmp;
        const ta = a.createdAt?.toMillis() ?? 0;
        const tb = b.createdAt?.toMillis() ?? 0;
        return tb - ta || b.rxNumber.localeCompare(a.rxNumber);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPrescriptionById(
  role: UserRole,
  prescriptionId: string,
): Promise<PrescriptionRecord | null> {
  if (!isAdminRole(role) && role !== 'doctor') return null;
  const cleanId = sanitizeId(prescriptionId);
  const path = `prescriptions/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'prescriptions', cleanId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as PrescriptionRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Operational prescription dispatch status (ZERO clinical info).
 */
export async function fetchPrescriptionDispatches(
  role: UserRole,
  effectiveDoctorId?: string,
): Promise<PrescriptionDispatchRecord[]> {
  const path = 'prescriptionDispatches';
  try {
    let q;
    if (isAdminRole(role)) {
      q = query(collection(db, path), limit(300));
    } else if (role === 'doctor' && effectiveDoctorId) {
      q = query(
        collection(db, path),
        where('doctorId', '==', effectiveDoctorId),
        limit(300),
      );
    } else {
      q = query(
        collection(db, path),
        where('dispatchStatus', 'in', ['pending', 'ready', 'shared', 'delivered']),
        limit(300),
      );
    }
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PrescriptionDispatchRecord)
      .sort((a, b) => b.visitDate.localeCompare(a.visitDate) || b.rxNumber.localeCompare(a.rxNumber));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchActiveProcedures(role: UserRole): Promise<MasterProcedureRecord[]> {
  const c = isAdminRole(role) ? [limit(200)] : [where('active', '==', true), limit(200)];
  try {
    const snap = await getDocs(query(collection(db, 'masterProcedures'), ...c));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as MasterProcedureRecord)
      .filter((p) => p.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function fetchMasterCatalogs(role: UserRole): Promise<{
  medicines: MasterMedicineRecord[];
  labTests: MasterLabTestRecord[];
  imaging: MasterImagingRecord[];
  procedures: MasterProcedureRecord[];
}> {
  const c =
    isAdminRole(role) || role === 'lab_admin' || role === 'imaging_admin'
      ? [limit(250)]
      : [where('active', '==', true), limit(250)];
  try {
    const [medSnap, labSnap, imgSnap, procSnap] = await Promise.all([
      getDocs(query(collection(db, 'masterMedicines'), ...c)).catch(() => null),
      getDocs(query(collection(db, 'masterLabTests'), ...c)).catch(() => null),
      getDocs(query(collection(db, 'masterImaging'), ...c)).catch(() => null),
      getDocs(query(collection(db, 'masterProcedures'), ...c)).catch(() => null),
    ]);
    return {
      medicines: (medSnap?.docs || [])
        .map((d) => ({ id: d.id, ...d.data() }) as MasterMedicineRecord)
        .sort((a, b) => a.name.localeCompare(b.name)),
      labTests: (labSnap?.docs || [])
        .map((d) => ({ id: d.id, ...d.data() }) as MasterLabTestRecord)
        .sort((a, b) => a.name.localeCompare(b.name)),
      imaging: (imgSnap?.docs || [])
        .map((d) => ({ id: d.id, ...d.data() }) as MasterImagingRecord)
        .sort((a, b) => a.name.localeCompare(b.name)),
      procedures: (procSnap?.docs || [])
        .map((d) => ({ id: d.id, ...d.data() }) as MasterProcedureRecord)
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'masterCatalogs');
  }
}

export async function fetchAuditLogs(role: UserRole, actorUid: string): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(250))
      : query(collection(db, path), where('actorId', '==', actorUid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord)
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis() ?? 0;
        const tb = b.createdAt?.toMillis() ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// =============================================================================
// Server-Aggregated Exact Counts (Zero Hardcoded Stats)
// =============================================================================

export interface AdminAggregateMetrics {
  totalPatients: number;
  activeDoctors: number;
  activeReceptionists: number;
  totalPrescriptions: number;
  prescriptionsToday: number;
  draftPrescriptions: number;
  activeMedicines: number;
  activeLabTests: number;
  activeImaging: number;
  activeProcedures: number;
  commTotalDispatches: number;
  commSharedCount: number;
  commPendingCount: number;
  commByChannel: Record<CommunicationChannel, number>;
}

export async function fetchAdminAggregateMetrics(): Promise<AdminAggregateMetrics> {
  const today = getTodayIsoDate();
  try {
    const [
      patientsCnt,
      activeDocsCnt,
      activeRecCnt,
      rxTotalCnt,
      rxTodayCnt,
      rxDraftCnt,
      medCnt,
      labCnt,
      imgCnt,
      procCnt,
      dispatchesSnap,
    ] = await Promise.all([
      getCountFromServer(collection(db, 'patients')),
      getCountFromServer(
        query(collection(db, 'staffRoles'), where('role', '==', 'doctor'), where('active', '==', true)),
      ),
      getCountFromServer(
        query(
          collection(db, 'staffRoles'),
          where('role', '==', 'receptionist'),
          where('active', '==', true),
        ),
      ),
      getCountFromServer(collection(db, 'prescriptions')),
      getCountFromServer(query(collection(db, 'prescriptions'), where('visitDate', '==', today))),
      getCountFromServer(query(collection(db, 'prescriptions'), where('status', '==', 'draft'))),
      getCountFromServer(query(collection(db, 'masterMedicines'), where('active', '==', true))),
      getCountFromServer(query(collection(db, 'masterLabTests'), where('active', '==', true))),
      getCountFromServer(query(collection(db, 'masterImaging'), where('active', '==', true))),
      getCountFromServer(query(collection(db, 'masterProcedures'), where('active', '==', true))),
      getDocs(query(collection(db, 'prescriptionDispatches'), limit(300))),
    ]);

    const commByChannel: Record<CommunicationChannel, number> = {
      none: 0,
      whatsapp: 0,
      sms: 0,
      email: 0,
      print: 0,
    };
    let commSharedCount = 0;
    let commPendingCount = 0;

    dispatchesSnap.docs.forEach((d) => {
      const data = d.data() as PrescriptionDispatchRecord;
      if (data.dispatchStatus === 'shared' || data.dispatchStatus === 'delivered') {
        commSharedCount += 1;
      } else {
        commPendingCount += 1;
      }
      if (data.channel in commByChannel) {
        commByChannel[data.channel] += 1;
      }
    });

    return {
      totalPatients: patientsCnt.data().count,
      activeDoctors: activeDocsCnt.data().count,
      activeReceptionists: activeRecCnt.data().count,
      totalPrescriptions: rxTotalCnt.data().count,
      prescriptionsToday: rxTodayCnt.data().count,
      draftPrescriptions: rxDraftCnt.data().count,
      activeMedicines: medCnt.data().count,
      activeLabTests: labCnt.data().count,
      activeImaging: imgCnt.data().count,
      activeProcedures: procCnt.data().count,
      commTotalDispatches: dispatchesSnap.size,
      commSharedCount,
      commPendingCount,
      commByChannel,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminMetrics');
  }
}

// =============================================================================
// Mutations: Patients, Prescriptions, Dispatches, Staff, Masters
// =============================================================================

export async function createPatient(
  actor: { uid: string; name: string; role: UserRole },
  input: {
    uhid: string;
    fullName: string;
    mobile: string;
    age: number;
    gender: GenderOption;
    assignedDoctorId: string;
    assignedDoctorName: string;
  },
): Promise<PatientRecord> {
  const patientId = generateSafeDocId('pat');
  const today = getTodayIsoDate();
  const normalizedUhid = normalizeCode(input.uhid || '', FIELD_LIMITS.uhidMax);
  const uhid =
    normalizedUhid.length >= 1 && PATTERNS.uhid.test(normalizedUhid)
      ? normalizedUhid
      : `CSS-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const fullName = clampStr(input.fullName || '', FIELD_LIMITS.fullNameMax) || 'Walk-in Patient';
  const mobile = clampStr(input.mobile || '', FIELD_LIMITS.mobileMax);

  const payload = {
    uhid,
    fullName,
    mobile,
    age: Math.max(0, Math.min(130, Math.round(Number(input.age) || 0))),
    gender: input.gender || 'Other',
    registrationDate: today,
    lastVisitDate: today,
    assignedDoctorId: sanitizeId(input.assignedDoctorId || actor.uid),
    assignedDoctorName: clampStr(input.assignedDoctorName || '', FIELD_LIMITS.displayNameMax),
    registeredBy: actor.uid,
    status: 'active' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'patients', patientId), payload);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PATIENT_REGISTERED',
      resourceType: 'patients',
      resourceId: patientId,
      summary: `Registered patient ${uhid}${payload.assignedDoctorName ? ` assigned to ${payload.assignedDoctorName}` : ''}`,
    });
    return { id: patientId, ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `patients/${patientId}`);
  }
}

export async function updatePatientDetails(
  actor: { uid: string; name: string; role: UserRole },
  patientId: string,
  updates: {
    fullName: string;
    mobile: string;
    age: number;
    gender: GenderOption;
    assignedDoctorId: string;
    assignedDoctorName: string;
    status: 'active' | 'inactive';
  },
): Promise<void> {
  const path = `patients/${patientId}`;
  try {
    await updateDoc(doc(db, 'patients', patientId), {
      fullName: clampStr(updates.fullName || '', FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
      mobile: clampStr(updates.mobile || '', FIELD_LIMITS.mobileMax),
      age: Math.max(0, Math.min(130, Math.round(Number(updates.age) || 0))),
      gender: updates.gender || 'Other',
      assignedDoctorId: sanitizeId(updates.assignedDoctorId || actor.uid),
      assignedDoctorName: clampStr(updates.assignedDoctorName || '', FIELD_LIMITS.displayNameMax),
      status: updates.status || 'active',
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PATIENT_UPDATED',
      resourceType: 'patients',
      resourceId: patientId,
      summary: `Updated demographic details for patient record ${patientId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function savePrescription(
  actor: { uid: string; name: string; role: UserRole },
  patient: PatientRecord,
  input: {
    existingId?: string;
    existingRxNumber?: string;
    doctorId: string;
    doctorName: string;
    status: PrescriptionStatus;
    chiefComplaint: string;
    diagnosis: string;
    clinicalNotes: string;
    medicines: PrescriptionMedicineItem[];
    labTests: string[];
    imagingTests: string[];
    procedures: string[];
    referralDepartment?: string;
    referralDoctor?: string;
    referralDoctorId?: string;
    referralDate?: string;
    referralNotes?: string;
    clinicDoctors?: StaffRoleRecord[];
    appointmentId?: string;
    appointmentToken?: string;
    followUpDate: string;
    autoDispatch?: boolean;
  },
): Promise<{
  prescriptionId: string;
  rxNumber: string;
  referralAppointmentId?: string;
  referralAppointmentToken?: string;
}> {
  const isUpdate = Boolean(input.existingId);
  const prescriptionId = input.existingId ? sanitizeId(input.existingId) : generateSafeDocId('rx');
  const rxNumber = input.existingRxNumber || generateRxNumber();
  const today = getTodayIsoDate();

  const sanitizedMedicines = input.medicines
    .filter((m) => m.name.trim().length > 0)
    .slice(0, FIELD_LIMITS.medicinesMaxCount)
    .map((m) => ({
      name: clampStr(m.name, 120),
      dosage: clampStr(m.dosage, 64),
      frequency: clampStr(m.frequency, 64),
      duration: clampStr(m.duration, 64),
      instructions: clampStr(m.instructions || '', 200),
    }));

  const cleanList = (arr: string[], maxLen: number) =>
    arr
      .map((s) => clampStr(s, 140))
      .filter((s) => s.length > 0)
      .slice(0, maxLen);

  const cleanLabTests = cleanList(input.labTests, FIELD_LIMITS.labTestsMaxCount);
  const cleanImagingTests = cleanList(input.imagingTests, FIELD_LIMITS.imagingTestsMaxCount);
  const cleanProcedures = cleanList(input.procedures, FIELD_LIMITS.proceduresMaxCount);
  const rawReferralDepartment = clampStr(input.referralDepartment || '', 100);
  const rawReferralDoctor = clampStr(input.referralDoctor || '', 120);
  const rawReferralDoctorId = input.referralDoctorId ? sanitizeId(input.referralDoctorId) : '';
  const referralNotes = clampStr(input.referralNotes || '', 300);
  const referralDate =
    input.referralDate && PATTERNS.date.test(input.referralDate) ? input.referralDate : today;

  const hasReferral = Boolean(rawReferralDepartment || rawReferralDoctor || rawReferralDoctorId);
  const resolvedRef = hasReferral
    ? resolveReferralTarget(
        input.clinicDoctors || [],
        rawReferralDoctorId,
        rawReferralDoctor,
        rawReferralDepartment,
      )
    : null;

  const referralDepartment = resolvedRef ? resolvedRef.department : rawReferralDepartment;
  const referralDoctor = resolvedRef
    ? resolvedRef.displayDoctorLabel
    : rawReferralDoctor;
  const referralDoctorId = resolvedRef?.matchedDoctorUid || '';

  const cleanAppointmentId = input.appointmentId ? sanitizeId(input.appointmentId) : '';
  const cleanAppointmentToken = input.appointmentToken
    ? normalizeCode(input.appointmentToken, 32)
    : '';
  const followUpDate = PATTERNS.date.test(input.followUpDate) ? input.followUpDate : '';

  const draftBillId = sanitizeId(`bill_${prescriptionId}`.slice(0, FIELD_LIMITS.idMax));
  const refAppointmentId = hasReferral
    ? sanitizeId(`ref_${prescriptionId}`.slice(0, FIELD_LIMITS.idMax))
    : '';

  if (isUpdate && !isAdminRole(actor.role) && sanitizeId(input.doctorId) !== actor.uid) {
    throw new Error('Only the authoring doctor or an administrator can modify this draft prescription.');
  }

  let referralAppointmentToken = '';
  try {
    const [
      billTemplate,
      existingBillSnap,
      savedPriceMap,
      appointmentSnap,
      existingRefAptSnap,
      allAppointmentsForToken,
    ] = await Promise.all([
      fetchDocumentTemplate('bill'),
      getDoc(doc(db, 'bills', draftBillId)).catch(() => null),
      fetchItemPriceMap().catch(() => new Map()),
      cleanAppointmentId ? getDoc(doc(db, 'appointments', cleanAppointmentId)).catch(() => null) : Promise.resolve(null),
      refAppointmentId ? getDoc(doc(db, 'appointments', refAppointmentId)).catch(() => null) : Promise.resolve(null),
      hasReferral
        ? fetchAppointments(actor.role, { includeAllDoctors: true }).catch(() => [] as AppointmentRecord[])
        : Promise.resolve([] as AppointmentRecord[]),
    ]);

    const existingRefAptData =
      existingRefAptSnap && existingRefAptSnap.exists()
        ? (existingRefAptSnap.data() as Partial<AppointmentRecord>)
        : null;
    referralAppointmentToken = hasReferral
      ? existingRefAptData?.tokenNumber ||
        generateReferralToken(referralDate, allAppointmentsForToken)
      : '';

    const batch = writeBatch(db);
    const rxRef = doc(db, 'prescriptions', prescriptionId);

    if (isUpdate) {
      const updateFields: Record<string, unknown> = {
        status: input.status,
        chiefComplaint: clampStr(input.chiefComplaint, FIELD_LIMITS.chiefComplaintMax),
        diagnosis: clampStr(input.diagnosis, FIELD_LIMITS.diagnosisMax),
        clinicalNotes: clampStr(input.clinicalNotes, FIELD_LIMITS.clinicalNotesMax),
        medicines: sanitizedMedicines,
        labTests: cleanLabTests,
        imagingTests: cleanImagingTests,
        procedures: cleanProcedures,
        referralDepartment,
        referralDoctor,
        referralDoctorId,
        referralNotes,
        referralAppointmentId: refAppointmentId,
        referralAppointmentToken,
        followUpDate,
        updatedAt: serverTimestamp(),
      };
      if (cleanAppointmentId) {
        updateFields.appointmentId = cleanAppointmentId;
        updateFields.appointmentToken = cleanAppointmentToken;
      }
      batch.update(rxRef, updateFields);
    } else {
      batch.set(rxRef, {
        rxNumber,
        patientId: patient.id,
        patientUhid: patient.uhid,
        patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
        doctorId: sanitizeId(input.doctorId),
        doctorName: clampStr(input.doctorName, FIELD_LIMITS.displayNameMax),
        status: input.status,
        visitDate: today,
        chiefComplaint: clampStr(input.chiefComplaint, FIELD_LIMITS.chiefComplaintMax),
        diagnosis: clampStr(input.diagnosis, FIELD_LIMITS.diagnosisMax),
        clinicalNotes: clampStr(input.clinicalNotes, FIELD_LIMITS.clinicalNotesMax),
        medicines: sanitizedMedicines,
        labTests: cleanLabTests,
        imagingTests: cleanImagingTests,
        procedures: cleanProcedures,
        referralDepartment,
        referralDoctor,
        referralDoctorId,
        referralNotes,
        referralAppointmentId: refAppointmentId,
        referralAppointmentToken,
        appointmentId: cleanAppointmentId,
        appointmentToken: cleanAppointmentToken,
        followUpDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Update patient's lastVisitDate
    batch.update(doc(db, 'patients', patient.id), {
      lastVisitDate: today,
      updatedAt: serverTimestamp(),
    });

    // Atomically link and progress appointment when consultation Rx is saved from an appointment
    if (cleanAppointmentId && appointmentSnap && appointmentSnap.exists()) {
      const aptData = appointmentSnap.data() as Partial<AppointmentRecord>;
      const isActiveStatus =
        aptData.status === 'scheduled' ||
        aptData.status === 'checked-in' ||
        aptData.status === 'in-consultation';
      if (isAdminRole(actor.role) || isActiveStatus) {
        const aptUpdate: Record<string, unknown> = {
          prescriptionId,
          rxNumber,
          status: input.status === 'finalized' ? 'completed' : 'in-consultation',
          updatedAt: serverTimestamp(),
        };
        if (aptData.doctorId && aptData.doctorId.startsWith('dept_')) {
          aptUpdate.doctorId = sanitizeId(input.doctorId);
          aptUpdate.doctorName = clampStr(input.doctorName, 100);
        }
        batch.update(doc(db, 'appointments', cleanAppointmentId), aptUpdate);
      }
    }

    // Atomically queue/sync a Referral Appointment for the target Doctor / Department
    if (hasReferral && resolvedRef && refAppointmentId) {
      const refAptRef = doc(db, 'appointments', refAppointmentId);
      const refStatus: AppointmentStatus = referralDate === today ? 'checked-in' : 'scheduled';
      const detailText =
        referralNotes ||
        clampStr(input.diagnosis, 160) ||
        clampStr(input.chiefComplaint, 160);
      const refReason = clampStr(
        `Referred by ${input.doctorName}${detailText ? ` — ${detailText}` : ''}`,
        300,
      );

      if (!existingRefAptData) {
        batch.set(refAptRef, {
          tokenNumber: referralAppointmentToken,
          patientId: patient.id,
          patientUhid: patient.uhid,
          patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
          patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
          doctorId: resolvedRef.doctorId,
          doctorName: resolvedRef.doctorName,
          department: resolvedRef.department,
          appointmentDate: referralDate,
          timeSlot: 'Referral',
          visitType: 'Referral' as AppointmentVisitType,
          status: refStatus,
          reason: refReason,
          prescriptionId: '',
          rxNumber: '',
          referredByName: clampStr(input.doctorName, 100),
          referredFromRx: rxNumber,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const canUpdateRef =
          !existingRefAptData.prescriptionId &&
          (existingRefAptData.status === 'scheduled' ||
            existingRefAptData.status === 'checked-in') &&
          (isAdminRole(actor.role) || existingRefAptData.createdBy === actor.uid);
        if (canUpdateRef) {
          batch.update(refAptRef, {
            doctorId: resolvedRef.doctorId,
            doctorName: resolvedRef.doctorName,
            department: resolvedRef.department,
            appointmentDate: referralDate,
            timeSlot: 'Referral',
            status: refStatus,
            reason: refReason,
            referredByName: clampStr(input.doctorName, 100),
            referredFromRx: rxNumber,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    // Atomically create operational dispatch record when finalized (strictly NO clinical fields!)
    if (input.status === 'finalized') {
      const dispatchRef = doc(db, 'prescriptionDispatches', `disp_${prescriptionId}`);
      batch.set(dispatchRef, {
        prescriptionId,
        rxNumber,
        patientId: patient.id,
        patientUhid: patient.uhid,
        patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
        patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
        doctorId: sanitizeId(input.doctorId),
        doctorName: clampStr(input.doctorName, FIELD_LIMITS.displayNameMax),
        visitDate: today,
        dispatchStatus: (input.autoDispatch ? 'ready' : 'pending') as DispatchStatus,
        channel: 'none' as CommunicationChannel,
        sharedCount: 0,
        sharedBy: '',
        sharedDate: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Atomically create or sync a non-clinical Draft Bill containing all prescribed
    // medicines, lab tests, imaging studies, and procedures (pre-filled from saved backend item prices).
    const billRef = doc(db, 'bills', draftBillId);
    const freshDraftItems = buildDraftBillItemsFromPrescription(
      sanitizedMedicines,
      cleanLabTests,
      cleanImagingTests,
      cleanProcedures,
      savedPriceMap,
    );

    if (existingBillSnap && !existingBillSnap.exists()) {
      const totals = calculateBillTotals(freshDraftItems, 0, billTemplate.defaultTaxPercent || 0);
      batch.set(billRef, {
        billNumber: generateBillNumber(billTemplate.billPrefix || 'INV'),
        patientId: patient.id,
        patientUhid: patient.uhid,
        patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
        patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
        doctorName: clampStr(input.doctorName, 100),
        billDate: today,
        items: freshDraftItems,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxPercent: totals.taxPercent,
        taxAmount: totals.taxAmount,
        grandTotal: totals.grandTotal,
        paymentMethod: 'cash' as PaymentMethod,
        paymentStatus: 'draft' as PaymentStatus,
        notes: clampStr(
          `Auto-drafted from ${rxNumber} — review and enter item prices before finalizing.`,
          300,
        ),
        prescriptionId,
        rxNumber,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (existingBillSnap && existingBillSnap.exists()) {
      const existingBill = existingBillSnap.data() as Partial<BillRecord>;
      const canSyncDraft =
        existingBill.paymentStatus === 'draft' &&
        (isAdminRole(actor.role) || existingBill.createdBy === actor.uid);

      if (canSyncDraft) {
        const existingPriceMap = new Map<string, { quantity: number; unitPrice: number }>();
        for (const row of existingBill.items || []) {
          existingPriceMap.set(row.description.trim().toLowerCase(), {
            quantity: row.quantity,
            unitPrice: row.unitPrice,
          });
        }
        const mergedItems = freshDraftItems.map((item) => {
          const prev = existingPriceMap.get(item.description.trim().toLowerCase());
          if (prev && prev.unitPrice > 0) {
            return {
              description: item.description,
              quantity: Math.max(1, Math.min(1000, prev.quantity)),
              unitPrice: Math.max(0, Math.min(1000000, prev.unitPrice)),
            };
          }
          if (prev) {
            return {
              description: item.description,
              quantity: Math.max(1, Math.min(1000, prev.quantity)),
              unitPrice: item.unitPrice,
            };
          }
          return item;
        });
        const totals = calculateBillTotals(
          mergedItems,
          Number(existingBill.discountAmount) || 0,
          Number(existingBill.taxPercent) || 0,
        );
        batch.update(billRef, {
          items: mergedItems,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          grandTotal: totals.grandTotal,
          notes: clampStr(
            existingBill.notes ||
              `Auto-drafted from ${rxNumber} — review and enter item prices before finalizing.`,
            300,
          ),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `prescriptions/${prescriptionId}`);
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: input.status === 'finalized' ? 'PRESCRIPTION_FINALIZED' : 'PRESCRIPTION_DRAFT_SAVED',
    resourceType: 'prescriptions',
    resourceId: prescriptionId,
    summary: `${input.status === 'finalized' ? 'Finalized' : 'Saved draft'} ${rxNumber} for ${patient.uhid} & synced draft bill${hasReferral ? ` · queued referral ${referralAppointmentToken}` : ''}`,
  });

  return {
    prescriptionId,
    rxNumber,
    referralAppointmentId: refAppointmentId || undefined,
    referralAppointmentToken: referralAppointmentToken || undefined,
  };
}

export async function sharePrescriptionDispatch(
  actor: { uid: string; name: string; role: UserRole },
  dispatch: PrescriptionDispatchRecord,
  channel: Exclude<CommunicationChannel, 'none'>,
  newStatus: DispatchStatus = 'shared',
): Promise<void> {
  const path = `prescriptionDispatches/${dispatch.id}`;
  try {
    await updateDoc(doc(db, 'prescriptionDispatches', dispatch.id), {
      dispatchStatus: newStatus,
      channel,
      sharedCount: Math.min(100, (dispatch.sharedCount || 0) + 1),
      sharedBy: clampStr(actor.name, 128),
      sharedDate: getTodayIsoDate(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PRESCRIPTION_SHARED',
      resourceType: 'prescriptionDispatches',
      resourceId: dispatch.id,
      summary: `Shared ${dispatch.rxNumber} (${dispatch.patientUhid}) via ${channel.toUpperCase()}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =============================================================================
// Admin Mutations: Staff Users & Master Catalogs
// =============================================================================

export async function upsertStaffMember(
  actor: { uid: string; name: string; role: UserRole },
  input: {
    uid?: string;
    displayName: string;
    role: UserRole;
    specialization: string;
    department: string;
    active: boolean;
    email: string;
    mobile: string;
    licenseNumber: string;
    loginId?: string;
    authMethod?: AuthMethod;
    dailyAppointmentLimit?: number;
    consultationFee?: number;
  },
): Promise<string> {
  const targetUid = input.uid ? sanitizeId(input.uid) : generateSafeDocId(input.role.slice(0, 3));
  const rolePath = `staffRoles/${targetUid}`;
  const privPath = `staffPrivate/${targetUid}`;
  const adminPath = `admins/${targetUid}`;

  const roleRef = doc(db, 'staffRoles', targetUid);
  const privRef = doc(db, 'staffPrivate', targetUid);
  const adminRef = doc(db, 'admins', targetUid);

  const rawDisplayName = clampStr(input.displayName || '', FIELD_LIMITS.displayNameMax);
  const safeDisplayName = rawDisplayName.length >= 2 ? rawDisplayName : 'Staff Member';

  const normalizedLoginId =
    input.loginId !== undefined
      ? normalizeLoginId(input.loginId).slice(0, FIELD_LIMITS.loginIdMax)
      : undefined;
  if (normalizedLoginId && !PATTERNS.loginId.test(normalizedLoginId)) {
    throw new Error(
      'User ID may only contain lowercase letters, numbers, dots (.), underscores (_), or hyphens (-).',
    );
  }

  // 1. Check & write staffRoles/{targetUid}
  let roleExists = false;
  try {
    const existingRoleSnap = await getDoc(roleRef);
    roleExists = existingRoleSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rolePath);
  }

  const cleanDailyLimit =
    input.dailyAppointmentLimit !== undefined
      ? Math.round(clampNumber(Number(input.dailyAppointmentLimit), 0, 300, 0))
      : undefined;
  const cleanConsultFee =
    input.consultationFee !== undefined
      ? Math.round(clampNumber(Number(input.consultationFee), 0, 100000, 0) * 100) / 100
      : undefined;

  try {
    if (!roleExists) {
      const createPayload: Record<string, unknown> = {
        uid: targetUid,
        displayName: safeDisplayName,
        role: input.role,
        specialization: clampStr(input.specialization, 100),
        department: clampStr(input.department, 100),
        active: Boolean(input.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (normalizedLoginId !== undefined) {
        createPayload.loginId = normalizedLoginId;
      }
      if (input.authMethod) {
        createPayload.authMethod = input.authMethod;
      }
      if (cleanDailyLimit !== undefined) {
        createPayload.dailyAppointmentLimit = cleanDailyLimit;
      }
      if (cleanConsultFee !== undefined) {
        createPayload.consultationFee = cleanConsultFee;
      }
      await setDoc(roleRef, createPayload);
    } else {
      const updatePayload: Record<string, unknown> = {
        displayName: safeDisplayName,
        role: input.role,
        specialization: clampStr(input.specialization, 100),
        department: clampStr(input.department, 100),
        active: Boolean(input.active),
        updatedAt: serverTimestamp(),
      };
      if (normalizedLoginId !== undefined) {
        updatePayload.loginId = normalizedLoginId;
      }
      if (input.authMethod) {
        updatePayload.authMethod = input.authMethod;
      }
      if (cleanDailyLimit !== undefined) {
        updatePayload.dailyAppointmentLimit = cleanDailyLimit;
      }
      if (cleanConsultFee !== undefined) {
        updatePayload.consultationFee = cleanConsultFee;
      }
      await updateDoc(roleRef, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      roleExists ? OperationType.UPDATE : OperationType.CREATE,
      rolePath,
    );
  }

  // 2. Check & write staffPrivate/{targetUid}
  let privExists = false;
  try {
    const existingPrivSnap = await getDoc(privRef);
    privExists = existingPrivSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privPath);
  }

  try {
    if (!privExists) {
      await setDoc(privRef, {
        uid: targetUid,
        email: clampStr(input.email, FIELD_LIMITS.emailMax),
        mobile: clampStr(input.mobile, 24),
        licenseNumber: clampStr(input.licenseNumber, 64),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privRef, {
        email: clampStr(input.email, FIELD_LIMITS.emailMax),
        mobile: clampStr(input.mobile, 24),
        licenseNumber: clampStr(input.licenseNumber, 64),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      privExists ? OperationType.UPDATE : OperationType.CREATE,
      privPath,
    );
  }

  // 3. Sync admins/{targetUid} registry when granting or revoking Administrator role
  let adminExists = false;
  try {
    const existingAdminSnap = await getDoc(adminRef);
    adminExists = existingAdminSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, adminPath);
  }

  if (isAdminRole(input.role) && input.active) {
    if (!adminExists) {
      try {
        await setDoc(adminRef, {
          uid: targetUid,
          grantedBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, adminPath);
      }
    }
  } else if (adminExists && targetUid !== actor.uid) {
    try {
      await deleteDoc(adminRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, adminPath);
    }
  }

  // 4. Append audit log (never log passwords)
  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: roleExists ? 'STAFF_UPDATED' : 'STAFF_CREATED',
    resourceType: 'staffRoles',
    resourceId: targetUid,
    summary: `${roleExists ? 'Updated' : 'Added'} staff member ${safeDisplayName} (${input.role})${normalizedLoginId ? ` [ID: ${normalizedLoginId}]` : ''}`,
  });

  return targetUid;
}

/**
 * Provisions a new User ID + Password login via Firebase Auth (isolated secondary app)
 * and registers the staff member's RBAC role and optional private details in Firestore.
 */
export async function createStaffWithPassword(
  actor: { uid: string; name: string; role: UserRole },
  input: {
    loginId: string;
    password: string;
    displayName: string;
    role: UserRole;
    specialization: string;
    department: string;
    active: boolean;
    email: string;
    mobile: string;
    licenseNumber: string;
    dailyAppointmentLimit?: number;
    consultationFee?: number;
  },
): Promise<{ uid: string; loginId: string }> {
  const rawDisplayName = clampStr(input.displayName || '', FIELD_LIMITS.displayNameMax);
  const safeDisplayName =
    rawDisplayName.length >= 2 ? rawDisplayName : input.loginId.trim() || 'Staff Member';

  const cleanLoginId = normalizeLoginId(input.loginId);
  if (!isValidLoginId(cleanLoginId)) {
    throw new Error(
      'Login User ID must be 3–40 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
    );
  }
  if (input.password.length < FIELD_LIMITS.passwordMin) {
    throw new Error(`Password must be at least ${FIELD_LIMITS.passwordMin} characters long.`);
  }

  const newUid = await provisionStaffPasswordAccount(cleanLoginId, input.password);
  await upsertStaffMember(actor, {
    uid: newUid,
    displayName: safeDisplayName,
    role: input.role,
    specialization: input.specialization,
    department: input.department,
    active: input.active,
    email: input.email,
    mobile: input.mobile,
    licenseNumber: input.licenseNumber,
    loginId: cleanLoginId,
    authMethod: 'password',
    dailyAppointmentLimit: input.dailyAppointmentLimit,
    consultationFee: input.consultationFee,
  });

  return { uid: newUid, loginId: cleanLoginId };
}

/**
 * Admin Password Reset (Forgot Password Mode):
 * Provisions a fresh Login User ID & Password via isolated secondary auth, transfers the
 * staff member's full profile, role, assigned patients, and active/upcoming appointments,
 * and deactivates the old locked login so the staff member can sign in immediately.
 */
export async function resetStaffCredentialsAsAdmin(
  actor: { uid: string; name: string; role: UserRole },
  targetMember: StaffRoleRecord,
  targetPrivate: StaffPrivateRecord | undefined,
  input: {
    newLoginId: string;
    newPassword: string;
    deactivateOldAccount?: boolean;
  },
): Promise<{
  newUid: string;
  loginId: string;
  migratedPatients: number;
  migratedAppointments: number;
}> {
  const cleanLoginId = normalizeLoginId(input.newLoginId);
  if (!isValidLoginId(cleanLoginId)) {
    throw new Error(
      'New Login User ID must be 3–40 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
    );
  }
  if (input.newPassword.length < FIELD_LIMITS.passwordMin) {
    throw new Error(`New password must be at least ${FIELD_LIMITS.passwordMin} characters long.`);
  }

  const newUid = await provisionStaffPasswordAccount(cleanLoginId, input.newPassword);

  await upsertStaffMember(actor, {
    uid: newUid,
    displayName: targetMember.displayName,
    role: targetMember.role,
    specialization: targetMember.specialization || '',
    department: targetMember.department || '',
    active: true,
    email: targetPrivate?.email || '',
    mobile: targetPrivate?.mobile || '',
    licenseNumber: targetPrivate?.licenseNumber || '',
    loginId: cleanLoginId,
    authMethod: 'password',
  });

  // Deactivate the old locked account (never deactivate the currently signed-in Admin)
  const shouldDeactivateOld =
    input.deactivateOldAccount !== false && targetMember.uid !== actor.uid;
  if (shouldDeactivateOld) {
    try {
      await updateDoc(doc(db, 'staffRoles', targetMember.uid), {
        active: false,
        updatedAt: serverTimestamp(),
      });
      if (isAdminRole(targetMember.role)) {
        const oldAdminSnap = await getDoc(doc(db, 'admins', targetMember.uid));
        if (oldAdminSnap.exists()) {
          await deleteDoc(doc(db, 'admins', targetMember.uid));
        }
      }
    } catch {
      // Non-fatal if old profile was already archived
    }
  }

  // Migrate assigned patients & active/upcoming appointments for doctors so queues stay intact
  let migratedPatients = 0;
  let migratedAppointments = 0;
  if (targetMember.role === 'doctor' && targetMember.uid !== newUid) {
    try {
      const [patSnap, aptSnap] = await Promise.all([
        getDocs(query(collection(db, 'patients'), where('assignedDoctorId', '==', targetMember.uid), limit(300))),
        getDocs(query(collection(db, 'appointments'), where('doctorId', '==', targetMember.uid), limit(300))),
      ]);
      const batch = writeBatch(db);
      let ops = 0;
      patSnap.docs.forEach((d) => {
        if (ops < 400) {
          batch.update(d.ref, {
            assignedDoctorId: newUid,
            assignedDoctorName: targetMember.displayName,
            updatedAt: serverTimestamp(),
          });
          migratedPatients += 1;
          ops += 1;
        }
      });
      aptSnap.docs.forEach((d) => {
        const data = d.data() as Partial<AppointmentRecord>;
        const isActive =
          data.status === 'scheduled' ||
          data.status === 'checked-in' ||
          data.status === 'in-consultation';
        if (isActive && ops < 450) {
          batch.update(d.ref, {
            doctorId: newUid,
            doctorName: targetMember.displayName,
            updatedAt: serverTimestamp(),
          });
          migratedAppointments += 1;
          ops += 1;
        }
      });
      if (ops > 0) {
        await batch.commit();
      }
    } catch {
      // Keep credential reset successful even if optional migration hits a limit
    }
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'STAFF_PASSWORD_RESET',
    resourceType: 'staffRoles',
    resourceId: newUid,
    summary: `Reset password & issued login ID "${cleanLoginId}" for ${targetMember.displayName} (${targetMember.role})`,
  });

  return { newUid, loginId: cleanLoginId, migratedPatients, migratedAppointments };
}

/**
 * Admin Password Update (Same User ID): updates a staff member's password in-place
 * when their current password is known, without disturbing the Admin's session.
 */
export async function updateStaffPasswordWithCurrentAsAdmin(
  actor: { uid: string; name: string; role: UserRole },
  targetMember: StaffRoleRecord,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  if (!targetMember.loginId) {
    throw new Error('This staff member does not have a User ID & Password login yet.');
  }
  await adminChangeStaffPasswordWithCurrent(targetMember.loginId, currentPassword, newPassword);
  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'STAFF_PASSWORD_UPDATED',
    resourceType: 'staffRoles',
    resourceId: targetMember.uid,
    summary: `Updated password for ${targetMember.displayName} [ID: ${targetMember.loginId}]`,
  });
}

/**
 * Admin Email Password Reset: sends a Firebase password reset link to a real email address.
 */
export async function sendStaffPasswordResetEmailAsAdmin(
  actor: { uid: string; name: string; role: UserRole },
  targetMember: StaffRoleRecord,
  targetEmail: string,
): Promise<void> {
  const cleaned = targetEmail.trim().toLowerCase();
  if (!isRealEmailAddress(cleaned)) {
    throw new Error('Please provide a valid real email address to send a reset link.');
  }
  await sendUserPasswordResetEmail(cleaned);
  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'PASSWORD_RESET_EMAIL_SENT',
    resourceType: 'staffRoles',
    resourceId: targetMember.uid,
    summary: `Sent password reset email for ${targetMember.displayName}`,
  });
}

export async function saveMasterRecord(
  actor: { uid: string; name: string; role: UserRole },
  collectionName: 'masterMedicines' | 'masterLabTests' | 'masterImaging' | 'masterProcedures',
  existingId: string | undefined,
  fields: Record<string, string | number | boolean>,
): Promise<string> {
  const itemId = existingId ? sanitizeId(existingId) : generateSafeDocId('mst');
  const ref = doc(db, collectionName, itemId);
  try {
    const rawCode = normalizeCode(String(fields.code || ''), FIELD_LIMITS.codeMax);
    const cleanCode =
      rawCode.length >= 2 ? rawCode : `IT-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const rawName = clampStr(String(fields.name || ''), 120);
    const cleanName = rawName.length >= 2 ? rawName : cleanCode;
    if (existingId) {
      await updateDoc(ref, {
        ...fields,
        code: cleanCode,
        name: cleanName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        code: cleanCode,
        name: cleanName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: existingId ? 'MASTER_UPDATED' : 'MASTER_CREATED',
      resourceType: collectionName,
      resourceId: itemId,
      summary: `${existingId ? 'Updated' : 'Added'} ${cleanName} in ${collectionName}`,
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${itemId}`);
  }
}

/**
 * Idempotently imports the curated essential clinical catalog (medicines, lab tests,
 * imaging studies, and/or outpatient procedures) into Firestore without overwriting
 * or duplicating existing records. Admin-only.
 */
export async function syncEssentialMasterCatalog(
  actor: { uid: string; name: string; role: UserRole },
  target: 'medicines' | 'labs' | 'imaging' | 'procedures' | 'all',
): Promise<{ addedCount: number; skippedCount: number }> {
  try {
    const existing = await fetchMasterCatalogs('admin');
    const batch = writeBatch(db);
    let addedCount = 0;
    let skippedCount = 0;

    const addMissing = <T extends { id: string; code: string; name: string }>(
      collectionName: 'masterMedicines' | 'masterLabTests' | 'masterImaging' | 'masterProcedures',
      existingRows: Array<{ id: string; code: string; name: string }>,
      seeds: T[],
      toPayload: (item: T) => Record<string, unknown>,
    ) => {
      const idSet = new Set(existingRows.map((r) => r.id));
      const codeSet = new Set(existingRows.map((r) => r.code.trim().toUpperCase()));
      const nameSet = new Set(existingRows.map((r) => r.name.trim().toLowerCase()));

      for (const item of seeds) {
        const normCode = item.code.trim().toUpperCase();
        const normName = item.name.trim().toLowerCase();
        if (idSet.has(item.id) || codeSet.has(normCode) || nameSet.has(normName)) {
          skippedCount += 1;
          continue;
        }
        batch.set(doc(db, collectionName, item.id), {
          ...toPayload(item),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        idSet.add(item.id);
        codeSet.add(normCode);
        nameSet.add(normName);
        addedCount += 1;
      }
    };

    if (target === 'medicines' || target === 'all') {
      addMissing('masterMedicines', existing.medicines, ESSENTIAL_MEDICINES, (m) => ({
        code: m.code,
        name: m.name,
        genericName: m.genericName,
        form: m.form,
        strength: m.strength,
        category: m.category,
      }));
    }

    if (target === 'labs' || target === 'all') {
      addMissing('masterLabTests', existing.labTests, ESSENTIAL_LAB_TESTS, (l) => ({
        code: l.code,
        name: l.name,
        category: l.category,
        sampleType: l.sampleType,
        turnaroundHours: l.turnaroundHours,
      }));
    }

    if (target === 'imaging' || target === 'all') {
      addMissing('masterImaging', existing.imaging, ESSENTIAL_IMAGING, (i) => ({
        code: i.code,
        name: i.name,
        modality: i.modality,
        bodyPart: i.bodyPart,
      }));
    }

    if (target === 'procedures' || target === 'all') {
      addMissing('masterProcedures', existing.procedures, ESSENTIAL_PROCEDURES, (p) => ({
        code: p.code,
        name: p.name,
        department: p.department,
        durationMinutes: p.durationMinutes,
      }));
    }

    if (addedCount > 0) {
      await batch.commit();
      const targetLabel =
        target === 'all'
          ? 'all essential clinical catalogs'
          : target === 'medicines'
            ? 'essential medicines'
            : target === 'labs'
              ? 'essential laboratory tests'
              : target === 'imaging'
                ? 'essential imaging studies'
                : 'essential procedures';
      await recordAuditLog({
        actorId: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'MASTER_CATALOG_IMPORTED',
        resourceType: target === 'all' ? 'masterCatalogs' : `master_${target}`,
        resourceId: target,
        summary: `Imported ${addedCount} ${targetLabel} (${skippedCount} already present)`,
      });
    }

    return { addedCount, skippedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `syncEssentialMasterCatalog/${target}`);
  }
}

// =============================================================================
// Explicit User-Triggered Workspace Seeding (Never Auto-Run on Mount)
// =============================================================================

export async function seedClinicWorkspace(user: User): Promise<void> {
  const today = getTodayIsoDate();
  const d1 = getOffsetIsoDate(-1);
  const d3 = getOffsetIsoDate(-3);
  const d7 = getOffsetIsoDate(-7);
  const d14 = getOffsetIsoDate(-14);
  const d28 = getOffsetIsoDate(-28);
  const f3 = getOffsetIsoDate(3);
  const f7 = getOffsetIsoDate(7);
  const f14 = getOffsetIsoDate(14);

  const actorName = clampStr(user.displayName || 'Clinic Administrator', FIELD_LIMITS.displayNameMax) || 'Clinic Admin';
  const doc1Id = 'doc_mehta';
  const doc2Id = 'doc_kapoor';
  const rec1Id = 'rec_verma';

  try {
    // Batch 1: Settings, Staff, and Master Catalogs
    const batch1 = writeBatch(db);

    batch1.set(doc(db, 'clinicSettings', 'general'), {
      ...DEFAULT_CLINIC_SETTINGS,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });

    const staffSeeds: Array<Omit<StaffRoleRecord, 'id' | 'createdAt' | 'updatedAt'> & { email: string; mobile: string; license: string }> = [
      {
        uid: doc1Id,
        displayName: 'Dr. Ananya Mehta',
        role: 'doctor',
        specialization: 'Internal Medicine',
        department: 'General Medicine',
        active: true,
        email: 'ananya.mehta@clinicscriptstudio.org',
        mobile: '+1 555-201-4410',
        license: 'MD-88412',
      },
      {
        uid: doc2Id,
        displayName: 'Dr. Rohan Kapoor',
        role: 'doctor',
        specialization: 'Cardiology',
        department: 'Cardiology',
        active: true,
        email: 'rohan.kapoor@clinicscriptstudio.org',
        mobile: '+1 555-201-4419',
        license: 'MD-91204',
      },
      {
        uid: rec1Id,
        displayName: 'Priya Verma',
        role: 'receptionist',
        specialization: 'Front Desk & Dispatch',
        department: 'Patient Operations',
        active: true,
        email: 'priya.verma@clinicscriptstudio.org',
        mobile: '+1 555-201-4488',
        license: 'OPS-301',
      },
    ];

    for (const s of staffSeeds) {
      batch1.set(doc(db, 'staffRoles', s.uid), {
        uid: s.uid,
        displayName: s.displayName,
        role: s.role,
        specialization: s.specialization,
        department: s.department,
        active: s.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'staffPrivate', s.uid), {
        uid: s.uid,
        email: s.email,
        mobile: s.mobile,
        licenseNumber: s.license,
        updatedAt: serverTimestamp(),
      });
    }

    for (const m of ESSENTIAL_MEDICINES) {
      batch1.set(doc(db, 'masterMedicines', m.id), {
        code: m.code,
        name: m.name,
        genericName: m.genericName,
        form: m.form,
        strength: m.strength,
        category: m.category,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const l of ESSENTIAL_LAB_TESTS) {
      batch1.set(doc(db, 'masterLabTests', l.id), {
        code: l.code,
        name: l.name,
        category: l.category,
        sampleType: l.sampleType,
        turnaroundHours: l.turnaroundHours,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const i of ESSENTIAL_IMAGING) {
      batch1.set(doc(db, 'masterImaging', i.id), {
        code: i.code,
        name: i.name,
        modality: i.modality,
        bodyPart: i.bodyPart,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const pr of ESSENTIAL_PROCEDURES) {
      batch1.set(doc(db, 'masterProcedures', pr.id), {
        code: pr.code,
        name: pr.name,
        department: pr.department,
        durationMinutes: pr.durationMinutes,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch1.commit();

    // Batch 2: Patients, Prescriptions, Operational Dispatches, and Audit Logs
    const batch2 = writeBatch(db);
    const year = new Date().getFullYear();

    const patients = [
      { id: 'pat_001', uhid: `CSS-${year}-0001`, fullName: 'Aarav Kulkarni', mobile: '+1 555-310-1101', age: 42, gender: 'Male' as const, reg: today, last: today, docId: doc1Id, docName: 'Dr. Ananya Mehta' },
      { id: 'pat_002', uhid: `CSS-${year}-0002`, fullName: 'Elena Rostova', mobile: '+1 555-310-1102', age: 58, gender: 'Female' as const, reg: today, last: today, docId: doc2Id, docName: 'Dr. Rohan Kapoor' },
      { id: 'pat_003', uhid: `CSS-${year}-0003`, fullName: 'Marcus Vance', mobile: '+1 555-310-1103', age: 35, gender: 'Male' as const, reg: d1, last: today, docId: doc1Id, docName: 'Dr. Ananya Mehta' },
      { id: 'pat_004', uhid: `CSS-${year}-0004`, fullName: 'Sana Siddiqui', mobile: '+1 555-310-1104', age: 29, gender: 'Female' as const, reg: d3, last: d1, docId: doc1Id, docName: 'Dr. Ananya Mehta' },
      { id: 'pat_005', uhid: `CSS-${year}-0005`, fullName: 'David Okafor', mobile: '+1 555-310-1105', age: 64, gender: 'Male' as const, reg: d7, last: d3, docId: doc2Id, docName: 'Dr. Rohan Kapoor' },
      { id: 'pat_006', uhid: `CSS-${year}-0006`, fullName: 'Meera Nair', mobile: '+1 555-310-1106', age: 47, gender: 'Female' as const, reg: d14, last: d7, docId: doc1Id, docName: 'Dr. Ananya Mehta' },
      { id: 'pat_007', uhid: `CSS-${year}-0007`, fullName: 'Daniel Lindholm', mobile: '+1 555-310-1107', age: 51, gender: 'Male' as const, reg: d28, last: d14, docId: doc2Id, docName: 'Dr. Rohan Kapoor' },
      { id: 'pat_008', uhid: `CSS-${year}-0008`, fullName: 'Clara Chen', mobile: '+1 555-310-1108', age: 38, gender: 'Female' as const, reg: today, last: today, docId: doc2Id, docName: 'Dr. Rohan Kapoor' },
    ];

    for (const p of patients) {
      batch2.set(doc(db, 'patients', p.id), {
        uhid: p.uhid,
        fullName: p.fullName,
        mobile: p.mobile,
        age: p.age,
        gender: p.gender,
        registrationDate: p.reg,
        lastVisitDate: p.last,
        assignedDoctorId: p.docId,
        assignedDoctorName: p.docName,
        registeredBy: user.uid,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const prescriptions = [
      {
        id: 'rx_001',
        rxNumber: `RX-${year}-10001`,
        pat: patients[0],
        status: 'finalized' as const,
        visitDate: today,
        chiefComplaint: 'Persistent evening fatigue and elevated fasting glucose',
        diagnosis: 'Type 2 Diabetes Mellitus — Medication Titration',
        clinicalNotes: 'Reviewed glucometer log. Continue low-glycemic meal schedule.',
        medicines: [
          { name: 'Metformin 500mg ER', dosage: '500mg', frequency: 'Twice daily', duration: '30 days', instructions: 'Take with meals' },
          { name: 'Atorvastatin 20mg', dosage: '20mg', frequency: 'Once at night', duration: '30 days', instructions: 'After dinner' },
        ],
        labTests: ['HbA1c (Glycated Hemoglobin)', 'Fasting Lipid Profile'],
        imagingTests: [],
        procedures: [],
        followUpDate: f14,
        dispatch: { status: 'shared' as const, channel: 'whatsapp' as const, sharedCount: 1, sharedDate: today },
      },
      {
        id: 'rx_002',
        rxNumber: `RX-${year}-10002`,
        pat: patients[1],
        status: 'finalized' as const,
        visitDate: today,
        chiefComplaint: 'Intermittent palpitations and mild exertional dyspnea',
        diagnosis: 'Essential Hypertension — Stage 1',
        clinicalNotes: 'BP 146/92 mmHg seated. Ordered resting ECG and echocardiogram.',
        medicines: [
          { name: 'Amlodipine 5mg', dosage: '5mg', frequency: 'Once daily', duration: '30 days', instructions: 'Morning dose' },
        ],
        labTests: ['Comprehensive Metabolic Panel', 'Fasting Lipid Profile'],
        imagingTests: ['2D Echocardiogram'],
        procedures: ['12-Lead Resting ECG'],
        followUpDate: f7,
        dispatch: { status: 'ready' as const, channel: 'none' as const, sharedCount: 0, sharedDate: '' },
      },
      {
        id: 'rx_003',
        rxNumber: `RX-${year}-10003`,
        pat: patients[2],
        status: 'draft' as const,
        visitDate: today,
        chiefComplaint: 'Sore throat, low-grade fever for 3 days',
        diagnosis: 'Acute Pharyngitis (Pending CBC)',
        clinicalNotes: 'Awaiting rapid strep and CBC confirmation before finalizing antibiotic.',
        medicines: [
          { name: 'Acetaminophen 650mg', dosage: '650mg', frequency: 'Every 8 hours PRN', duration: '5 days', instructions: 'For fever' },
        ],
        labTests: ['Complete Blood Count (CBC)'],
        imagingTests: [],
        procedures: [],
        followUpDate: f3,
        dispatch: null,
      },
      {
        id: 'rx_004',
        rxNumber: `RX-${year}-10004`,
        pat: patients[3],
        status: 'finalized' as const,
        visitDate: d1,
        chiefComplaint: 'Seasonal nasal congestion and morning sneezing',
        diagnosis: 'Allergic Rhinitis',
        clinicalNotes: 'Advised saline nasal rinse and dust-mite precautions.',
        medicines: [
          { name: 'Cetirizine 10mg', dosage: '10mg', frequency: 'Once at night', duration: '14 days', instructions: 'May cause drowsiness' },
        ],
        labTests: ['Complete Blood Count (CBC)'],
        imagingTests: [],
        procedures: [],
        followUpDate: f14,
        dispatch: { status: 'delivered' as const, channel: 'sms' as const, sharedCount: 1, sharedDate: d1 },
      },
      {
        id: 'rx_005',
        rxNumber: `RX-${year}-10005`,
        pat: patients[4],
        status: 'finalized' as const,
        visitDate: d3,
        chiefComplaint: 'Routine post-statin lipid review and BP check',
        diagnosis: 'Hyperlipidemia & Controlled Hypertension',
        clinicalNotes: 'Good adherence. LDL trending down; continue current regimen.',
        medicines: [
          { name: 'Atorvastatin 20mg', dosage: '20mg', frequency: 'Once daily', duration: '60 days', instructions: 'Evening' },
          { name: 'Amlodipine 5mg', dosage: '5mg', frequency: 'Once daily', duration: '60 days', instructions: 'Morning' },
        ],
        labTests: ['Fasting Lipid Profile', 'C-Reactive Protein (hs-CRP)'],
        imagingTests: ['Chest X-Ray (PA View)'],
        procedures: ['24-Hour Ambulatory BP Setup'],
        followUpDate: f7,
        dispatch: { status: 'shared' as const, channel: 'email' as const, sharedCount: 2, sharedDate: d3 },
      },
      {
        id: 'rx_006',
        rxNumber: `RX-${year}-10006`,
        pat: patients[5],
        status: 'finalized' as const,
        visitDate: d7,
        chiefComplaint: 'Post-prandial epigastric burning',
        diagnosis: 'Gastroesophageal Reflux Disease (GERD)',
        clinicalNotes: 'Counseled on meal timing and avoiding late caffeine.',
        medicines: [
          { name: 'Pantoprazole 40mg', dosage: '40mg', frequency: 'Once daily', duration: '28 days', instructions: '30 min before breakfast' },
        ],
        labTests: ['Thyroid Panel (TSH, Free T4)'],
        imagingTests: ['Abdominal Ultrasound'],
        procedures: [],
        followUpDate: '',
        dispatch: { status: 'delivered' as const, channel: 'print' as const, sharedCount: 1, sharedDate: d7 },
      },
      {
        id: 'rx_007',
        rxNumber: `RX-${year}-10007`,
        pat: patients[6],
        status: 'draft' as const,
        visitDate: d14,
        chiefComplaint: 'Follow-up chest discomfort evaluation',
        diagnosis: 'Atypical Chest Pain — Workup In Progress',
        clinicalNotes: 'Pending outside stress echo upload.',
        medicines: [
          { name: 'Pantoprazole 40mg', dosage: '40mg', frequency: 'Once daily', duration: '14 days', instructions: 'Before breakfast' },
        ],
        labTests: ['Comprehensive Metabolic Panel'],
        imagingTests: ['2D Echocardiogram'],
        procedures: ['12-Lead Resting ECG'],
        followUpDate: f3,
        dispatch: null,
      },
    ];

    for (const rx of prescriptions) {
      batch2.set(doc(db, 'prescriptions', rx.id), {
        rxNumber: rx.rxNumber,
        patientId: rx.pat.id,
        patientUhid: rx.pat.uhid,
        patientName: rx.pat.fullName,
        doctorId: rx.pat.docId,
        doctorName: rx.pat.docName,
        status: rx.status,
        visitDate: rx.visitDate,
        chiefComplaint: rx.chiefComplaint,
        diagnosis: rx.diagnosis,
        clinicalNotes: rx.clinicalNotes,
        medicines: rx.medicines,
        labTests: rx.labTests,
        imagingTests: rx.imagingTests,
        procedures: rx.procedures,
        followUpDate: rx.followUpDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (rx.dispatch) {
        batch2.set(doc(db, 'prescriptionDispatches', `disp_${rx.id}`), {
          prescriptionId: rx.id,
          rxNumber: rx.rxNumber,
          patientId: rx.pat.id,
          patientUhid: rx.pat.uhid,
          patientName: rx.pat.fullName,
          patientMobile: rx.pat.mobile,
          doctorId: rx.pat.docId,
          doctorName: rx.pat.docName,
          visitDate: rx.visitDate,
          dispatchStatus: rx.dispatch.status,
          channel: rx.dispatch.channel,
          sharedCount: rx.dispatch.sharedCount,
          sharedBy: rx.dispatch.sharedCount > 0 ? 'Priya Verma' : '',
          sharedDate: rx.dispatch.sharedDate,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const auditSeeds = [
      { id: 'log_seed_1', action: 'WORKSPACE_INITIALIZED', resourceType: 'clinicSettings', resourceId: 'general', summary: 'Initialized clinic settings, staff directory, and master catalogs', eventDate: today },
      { id: 'log_seed_2', action: 'PATIENT_REGISTERED', resourceType: 'patients', resourceId: 'pat_001', summary: `Registered patient ${patients[0].uhid} assigned to Dr. Ananya Mehta`, eventDate: today },
      { id: 'log_seed_3', action: 'PRESCRIPTION_FINALIZED', resourceType: 'prescriptions', resourceId: 'rx_001', summary: `Finalized ${prescriptions[0].rxNumber} for ${patients[0].uhid}`, eventDate: today },
      { id: 'log_seed_4', action: 'PRESCRIPTION_SHARED', resourceType: 'prescriptionDispatches', resourceId: 'disp_rx_001', summary: `Shared ${prescriptions[0].rxNumber} via WHATSAPP`, eventDate: today },
      { id: 'log_seed_5', action: 'PRESCRIPTION_FINALIZED', resourceType: 'prescriptions', resourceId: 'rx_004', summary: `Finalized ${prescriptions[3].rxNumber} for ${patients[3].uhid}`, eventDate: d1 },
    ];

    for (const lg of auditSeeds) {
      batch2.set(doc(db, 'auditLogs', lg.id), {
        actorId: user.uid,
        actorName,
        actorRole: 'admin',
        action: lg.action,
        resourceType: lg.resourceType,
        resourceId: lg.resourceId,
        summary: lg.summary,
        eventDate: lg.eventDate,
        createdAt: serverTimestamp(),
      });
    }

    await batch2.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedClinicWorkspace');
  }
}

// ============================================================================
// Document Print & PDF Templates (Prescription Format & Bills Format)
// ============================================================================

const VALID_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const VALID_PRESETS: DocumentTemplatePreset[] = [
  'classic-stripe',
  'modern-header',
  'executive-bordered',
  'compact-receipt',
  'custom-letterhead',
];

function sanitizeHexColor(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  return VALID_HEX_COLOR.test(trimmed) ? trimmed : fallback;
}

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

export function getDefaultDocumentTemplate(type: DocumentTemplateType): DocumentTemplateConfig {
  if (type === 'bill') {
    return {
      id: 'bill',
      templateType: 'bill',
      preset: 'classic-stripe',
      paperSize: 'A4',
      primaryColor: '#3f6ebc',
      accentColor: '#171b2d',
      headerTitle: 'TAX INVOICE / CLINIC BILL',
      headerSubtitle: 'Outpatient Consultation & Diagnostic Services',
      footerPrimaryLabel: 'Clinic Address',
      footerSecondaryLabel: 'Billing Desk',
      appointmentCallout: '',
      termsText:
        'Thank you for visiting. Please retain this receipt for future follow-ups or insurance reimbursement.',
      currencySymbol: '₹',
      taxLabel: 'GST',
      defaultTaxPercent: 0,
      billPrefix: 'INV',
      marginTopMm: 18,
      marginBottomMm: 16,
      marginLeftMm: 16,
      marginRightMm: 16,
      backgroundOpacity: 100,
      hasUploadedBackground: false,
      hasUploadedLogo: false,
      showLeftStripe: true,
      showEmblem: true,
      showWatermark: false,
      showRegNo: true,
      showComplaintDiagnosis: false,
      showFollowUp: false,
      showSignature: true,
      showFooterBand: true,
      showPaidStamp: true,
      updatedBy: '',
      updatedAt: null,
    };
  }

  return {
    id: 'prescription',
    templateType: 'prescription',
    preset: 'classic-stripe',
    paperSize: 'A4',
    primaryColor: '#3f6ebc',
    accentColor: '#171b2d',
    headerTitle: '',
    headerSubtitle: '',
    footerPrimaryLabel: 'Clinic Address',
    footerSecondaryLabel: 'Clinic / Lab',
    appointmentCallout: '',
    termsText: '',
    currencySymbol: '₹',
    taxLabel: 'GST',
    defaultTaxPercent: 0,
    billPrefix: 'INV',
    marginTopMm: 18,
    marginBottomMm: 34,
    marginLeftMm: 20,
    marginRightMm: 14,
    backgroundOpacity: 100,
    hasUploadedBackground: false,
    hasUploadedLogo: false,
    showLeftStripe: true,
    showEmblem: true,
    showWatermark: true,
    showRegNo: true,
    showComplaintDiagnosis: true,
    showFollowUp: true,
    showSignature: true,
    showFooterBand: true,
    showPaidStamp: false,
    updatedBy: '',
    updatedAt: null,
  };
}

function mergeTemplateWithDefaults(
  type: DocumentTemplateType,
  raw: Partial<DocumentTemplateConfig> | null | undefined,
): DocumentTemplateConfig {
  const base = getDefaultDocumentTemplate(type);
  if (!raw) return base;
  const preset = VALID_PRESETS.includes(raw.preset as DocumentTemplatePreset)
    ? (raw.preset as DocumentTemplatePreset)
    : base.preset;
  const paperSize: PaperSizeOption = raw.paperSize === 'A5' ? 'A5' : 'A4';
  return {
    ...base,
    ...raw,
    id: type,
    templateType: type,
    preset,
    paperSize,
    primaryColor: sanitizeHexColor(raw.primaryColor, base.primaryColor),
    accentColor: sanitizeHexColor(raw.accentColor, base.accentColor),
  };
}

export async function fetchDocumentTemplate(
  type: DocumentTemplateType,
): Promise<DocumentTemplateConfig> {
  try {
    const snap = await getDoc(doc(db, 'documentTemplates', type));
    if (!snap.exists()) {
      return getDefaultDocumentTemplate(type);
    }
    return mergeTemplateWithDefaults(type, snap.data() as Partial<DocumentTemplateConfig>);
  } catch {
    return getDefaultDocumentTemplate(type);
  }
}

export async function saveDocumentTemplate(
  actor: { uid: string; name: string; role: UserRole },
  config: DocumentTemplateConfig,
): Promise<DocumentTemplateConfig> {
  const type: DocumentTemplateType = config.templateType === 'bill' ? 'bill' : 'prescription';
  const defaults = getDefaultDocumentTemplate(type);
  const preset = VALID_PRESETS.includes(config.preset) ? config.preset : defaults.preset;
  const paperSize: PaperSizeOption = config.paperSize === 'A5' ? 'A5' : 'A4';
  const safePrefix = normalizeCode(config.billPrefix || 'INV', 12);
  const billPrefix = safePrefix.length >= 2 ? safePrefix : 'INV';

  const mutableFields = {
    preset,
    paperSize,
    primaryColor: sanitizeHexColor(config.primaryColor, defaults.primaryColor),
    accentColor: sanitizeHexColor(config.accentColor, defaults.accentColor),
    headerTitle: clampStr(config.headerTitle || '', 120),
    headerSubtitle: clampStr(config.headerSubtitle || '', 160),
    footerPrimaryLabel: clampStr(config.footerPrimaryLabel || defaults.footerPrimaryLabel, 180),
    footerSecondaryLabel: clampStr(
      config.footerSecondaryLabel || defaults.footerSecondaryLabel,
      180,
    ),
    appointmentCallout: clampStr(config.appointmentCallout || '', 160),
    termsText: clampStr(config.termsText || '', 400),
    currencySymbol: clampStr(config.currencySymbol || '₹', 8) || '₹',
    taxLabel: clampStr(config.taxLabel || 'GST', 24) || 'GST',
    defaultTaxPercent: clampNumber(Number(config.defaultTaxPercent), 0, 100, 0),
    billPrefix,
    marginTopMm: clampNumber(Math.round(Number(config.marginTopMm)), 0, 120, defaults.marginTopMm),
    marginBottomMm: clampNumber(
      Math.round(Number(config.marginBottomMm)),
      0,
      120,
      defaults.marginBottomMm,
    ),
    marginLeftMm: clampNumber(Math.round(Number(config.marginLeftMm)), 0, 80, defaults.marginLeftMm),
    marginRightMm: clampNumber(
      Math.round(Number(config.marginRightMm)),
      0,
      80,
      defaults.marginRightMm,
    ),
    backgroundOpacity: clampNumber(Math.round(Number(config.backgroundOpacity)), 0, 100, 100),
    hasUploadedBackground: Boolean(config.hasUploadedBackground),
    hasUploadedLogo: Boolean(config.hasUploadedLogo),
    showLeftStripe: Boolean(config.showLeftStripe),
    showEmblem: Boolean(config.showEmblem),
    showWatermark: Boolean(config.showWatermark),
    showRegNo: Boolean(config.showRegNo),
    showComplaintDiagnosis: Boolean(config.showComplaintDiagnosis),
    showFollowUp: Boolean(config.showFollowUp),
    showSignature: Boolean(config.showSignature),
    showFooterBand: Boolean(config.showFooterBand),
    showPaidStamp: Boolean(config.showPaidStamp),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'documentTemplates', type);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        templateType: type,
        ...mutableFields,
      });
    }

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PRINT_TEMPLATE_UPDATED',
      resourceType: 'documentTemplates',
      resourceId: type,
      summary: `Updated ${type === 'bill' ? 'Bills / Invoice' : 'Prescription'} format (${preset}, ${paperSize})`,
    });

    return {
      ...defaults,
      ...mutableFields,
      id: type,
      templateType: type,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `documentTemplates/${type}`);
  }
}

// ============================================================================
// Operational Clinic Bills & Invoices (Admin & Receptionist)
// ============================================================================

export function generateBillNumber(prefix: string = 'INV'): string {
  const safePrefix = normalizeCode(prefix || 'INV', 8) || 'INV';
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(10000 + Math.random() * 89999));
  return `${safePrefix}-${year}-${suffix}`;
}

export function calculateBillTotals(
  items: BillLineItem[],
  discountAmount: number,
  taxPercent: number,
): {
  subtotal: number;
  discountAmount: number;
  taxPercent: number;
  taxAmount: number;
  grandTotal: number;
} {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const subtotal = round2(
    items.reduce((sum, item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const price = Math.max(0, Number(item.unitPrice) || 0);
      return sum + qty * price;
    }, 0),
  );
  const safeDiscount = round2(Math.min(subtotal, Math.max(0, Number(discountAmount) || 0)));
  const safeTaxPct = round2(clampNumber(Number(taxPercent) || 0, 0, 100, 0));
  const taxable = Math.max(0, subtotal - safeDiscount);
  const taxAmount = round2((taxable * safeTaxPct) / 100);
  const grandTotal = round2(taxable + taxAmount);
  return {
    subtotal,
    discountAmount: safeDiscount,
    taxPercent: safeTaxPct,
    taxAmount,
    grandTotal,
  };
}

/**
 * Normalizes any bill line description (e.g. "Medicine: Paracetamol 500mg (500mg, 5 days)",
 * "Lab Test: CBC", "Imaging: Chest X-Ray", "OPD Consultation") into a deterministic
 * Firestore document key so saved prices automatically apply to future prescriptions & bills.
 */
export function canonicalizeBillItemForPrice(description: string): {
  itemKey: string;
  canonicalName: string;
  category: ItemPriceCategory;
} {
  const trimmed = description.trim();
  let category: ItemPriceCategory = 'service';
  let canonicalName = trimmed;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('medicine:')) {
    category = 'medicine';
    // Strip trailing dosage/duration parenthetical so price matches the medicine regardless of regimen
    const base = trimmed.replace(/\s*\([^)]*\)\s*$/, '').trim();
    canonicalName = base || trimmed;
  } else if (lower.startsWith('lab test:')) {
    category = 'lab';
  } else if (lower.startsWith('imaging:')) {
    category = 'imaging';
  } else if (lower.startsWith('procedure:')) {
    category = 'procedure';
  } else if (lower.includes('consultation')) {
    category = 'consultation';
  }

  const slug = canonicalName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);

  return {
    itemKey: slug || 'item_default',
    canonicalName: clampStr(canonicalName, 140) || 'Service Item',
    category,
  };
}

/**
 * Fetches all saved item tariffs from Firestore (`itemPrices`) keyed by canonical `itemKey`.
 */
export async function fetchItemPriceMap(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const snap = await getDocs(
      query(collection(db, 'itemPrices'), where('unitPrice', '>=', 0), limit(500)),
    );
    snap.docs.forEach((d) => {
      const data = d.data() as Partial<ItemPriceRecord>;
      const key = (data.itemKey || d.id || '').trim();
      const price = Number(data.unitPrice);
      if (key && Number.isFinite(price) && price >= 0) {
        map.set(key, price);
      }
    });
  } catch {
    // Gracefully return empty map if rules/collection not initialized yet
  }
  return map;
}

export async function fetchSavedItemPrices(): Promise<ItemPriceRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'itemPrices'), where('unitPrice', '>=', 0), limit(500)),
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as ItemPriceRecord)
      .sort((a, b) => a.canonicalName.localeCompare(b.canonicalName));
  } catch {
    return [];
  }
}

/**
 * Persists prices (> 0) entered on a bill into the `itemPrices` catalog so future
 * prescriptions and bills for the same medicine, lab test, imaging, or procedure
 * automatically pick up the saved tariff.
 */
export async function saveItemPrice(
  actor: { uid: string; name: string; role: UserRole },
  name: string,
  category: ItemPriceCategory,
  unitPrice: number,
): Promise<void> {
  if (!isAdminRole(actor.role) && actor.role !== 'receptionist') return;
  const price = Math.round(clampNumber(Number(unitPrice) || 0, 0, 1000000, 0) * 100) / 100;
  if (price <= 0 || !name.trim()) return;
  const { itemKey, canonicalName } = canonicalizeBillItemForPrice(name);
  try {
    await setDoc(doc(db, 'itemPrices', itemKey), {
      itemKey,
      canonicalName,
      category,
      unitPrice: price,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not sync single itemPrice:', error);
  }
}

export async function saveItemPricesFromBill(
  actor: { uid: string; name: string; role: UserRole },
  items: BillLineItem[],
): Promise<void> {
  if (!isAdminRole(actor.role) && actor.role !== 'receptionist') return;

  const deduped = new Map<
    string,
    { itemKey: string; canonicalName: string; category: ItemPriceCategory; unitPrice: number }
  >();

  for (const item of items) {
    const price = Math.round(clampNumber(Number(item.unitPrice) || 0, 0, 1000000, 0) * 100) / 100;
    if (price <= 0 || !item.description.trim()) continue;
    const { itemKey, canonicalName, category } = canonicalizeBillItemForPrice(item.description);
    deduped.set(itemKey, { itemKey, canonicalName, category, unitPrice: price });
  }

  if (deduped.size === 0) return;

  try {
    const batch = writeBatch(db);
    deduped.forEach((entry) => {
      batch.set(doc(db, 'itemPrices', entry.itemKey), {
        itemKey: entry.itemKey,
        canonicalName: entry.canonicalName,
        category: entry.category,
        unitPrice: entry.unitPrice,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    // Non-fatal so bill save succeeds even if tariff sync encounters transient error
    console.warn('Could not sync itemPrices catalog:', error);
  }
}

export function lookupSavedItemPrice(
  description: string,
  priceMap?: Map<string, number>,
  fallback: number = 0,
): number {
  if (!priceMap || priceMap.size === 0) return fallback;
  const { itemKey } = canonicalizeBillItemForPrice(description);
  const found = priceMap.get(itemKey);
  return found !== undefined && found > 0 ? found : fallback;
}

export function buildDraftBillItemsFromPrescription(
  medicines: PrescriptionMedicineItem[],
  labTests: string[],
  imagingTests: string[],
  procedures: string[],
  priceMap?: Map<string, number>,
): BillLineItem[] {
  const lines: BillLineItem[] = [
    {
      description: 'OPD Consultation',
      quantity: 1,
      unitPrice: lookupSavedItemPrice('OPD Consultation', priceMap, 500),
    },
  ];

  for (const med of medicines) {
    const medName = med.name.trim();
    if (!medName) continue;
    const details = [med.dosage, med.duration]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
    const desc = clampStr(
      details ? `Medicine: ${medName} (${details})` : `Medicine: ${medName}`,
      140,
    );
    lines.push({
      description: desc,
      quantity: 1,
      unitPrice: lookupSavedItemPrice(desc, priceMap, 0),
    });
  }

  for (const lab of labTests) {
    const name = lab.trim();
    if (!name) continue;
    const desc = clampStr(`Lab Test: ${name}`, 140);
    lines.push({
      description: desc,
      quantity: 1,
      unitPrice: lookupSavedItemPrice(desc, priceMap, 0),
    });
  }

  for (const img of imagingTests) {
    const name = img.trim();
    if (!name) continue;
    const desc = clampStr(`Imaging: ${name}`, 140);
    lines.push({
      description: desc,
      quantity: 1,
      unitPrice: lookupSavedItemPrice(desc, priceMap, 0),
    });
  }

  for (const proc of procedures) {
    const name = proc.trim();
    if (!name) continue;
    const desc = clampStr(`Procedure: ${name}`, 140);
    lines.push({
      description: desc,
      quantity: 1,
      unitPrice: lookupSavedItemPrice(desc, priceMap, 0),
    });
  }

  return lines.slice(0, 60);
}

export function computeBillSettlement(
  grandTotal: number,
  paymentStatus: PaymentStatus,
  explicitAmountPaid?: number,
): { amountPaid: number; balanceDue: number } {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const total = round2(Math.max(0, Number(grandTotal) || 0));
  if (paymentStatus === 'paid') {
    return { amountPaid: total, balanceDue: 0 };
  }
  if (paymentStatus === 'draft' || paymentStatus === 'pending') {
    return { amountPaid: 0, balanceDue: total };
  }
  if (paymentStatus === 'refunded') {
    const paid = round2(Math.min(total, Math.max(0, Number(explicitAmountPaid ?? total) || 0)));
    return { amountPaid: paid, balanceDue: 0 };
  }
  const paid = round2(Math.min(total, Math.max(0, Number(explicitAmountPaid ?? 0) || 0)));
  return { amountPaid: paid, balanceDue: round2(Math.max(0, total - paid)) };
}

export function getEffectiveBillPaid(bill: BillRecord): number {
  if (bill.amountPaid !== undefined && Number.isFinite(bill.amountPaid)) {
    return Math.max(0, bill.amountPaid);
  }
  if (bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded') {
    return Math.max(0, bill.grandTotal || 0);
  }
  return 0;
}

export function getEffectiveBillBalance(bill: BillRecord): number {
  if (bill.paymentStatus === 'paid' || bill.paymentStatus === 'refunded') return 0;
  if (bill.balanceDue !== undefined && Number.isFinite(bill.balanceDue)) {
    return Math.max(0, bill.balanceDue);
  }
  return Math.max(0, (bill.grandTotal || 0) - getEffectiveBillPaid(bill));
}

export async function fetchBills(role: UserRole): Promise<BillRecord[]> {
  if (role === 'doctor') return [];
  try {
    const constraints: QueryConstraint[] = [];
    if (role === 'receptionist' || role === 'pharmacist' || isLabRole(role)) {
      constraints.push(
        where('paymentStatus', 'in', ['draft', 'paid', 'pending', 'partial', 'refunded']),
      );
    }
    constraints.push(limit(300));
    const snap = await getDocs(query(collection(db, 'bills'), ...constraints));
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BillRecord);
    rows.sort((a, b) => {
      const dateCmp = (b.billDate || '').localeCompare(a.billDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.billNumber || '').localeCompare(a.billNumber || '');
    });
    return rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bills');
  }
}

function sanitizeBillLineItems(items: BillLineItem[]): BillLineItem[] {
  const validCategories: ItemPriceCategory[] = [
    'consultation',
    'medicine',
    'lab',
    'imaging',
    'procedure',
    'service',
  ];
  const rawItems: BillLineItem[] = items
    .map((it) => {
      const desc = clampStr(it.description || '', 140);
      const base: BillLineItem = {
        description: desc,
        quantity: Math.round(clampNumber(Number(it.quantity) || 1, 1, 1000, 1)),
        unitPrice: Math.round(clampNumber(Number(it.unitPrice) || 0, 0, 1000000, 0) * 100) / 100,
      };
      if (it.category && validCategories.includes(it.category)) {
        base.category = it.category;
      }
      return base;
    })
    .filter((it) => it.description.length > 0)
    .slice(0, 60);

  return rawItems.length > 0
    ? rawItems
    : [{ description: 'General Consultation / Service', quantity: 1, unitPrice: 0, category: 'consultation' }];
}

export async function createBill(
  actor: { uid: string; name: string; role: UserRole },
  patient: PatientRecord,
  input: {
    billPrefix?: string;
    doctorName?: string;
    billDate?: string;
    items: BillLineItem[];
    discountAmount: number;
    discountReason?: string;
    taxPercent: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    amountPaid?: number;
    paymentReference?: string;
    appointmentId?: string;
    appointmentToken?: string;
    autoGenerated?: boolean;
    notes?: string;
  },
): Promise<BillRecord> {
  const cleanedItems = sanitizeBillLineItems(input.items);
  const billDate = PATTERNS.date.test(input.billDate || '') ? input.billDate! : getTodayIsoDate();
  const billNumber = generateBillNumber(input.billPrefix || 'INV');
  const totals = calculateBillTotals(cleanedItems, input.discountAmount, input.taxPercent);
  const settlement = computeBillSettlement(totals.grandTotal, input.paymentStatus, input.amountPaid);
  const billId = generateSafeDocId('bill');

  const cleanDiscountReason = clampStr(input.discountReason || '', 120);
  const cleanPaymentRef = clampStr(input.paymentReference || '', 64);
  const cleanAppointmentId = input.appointmentId ? sanitizeId(input.appointmentId) : '';
  const cleanAppointmentToken = input.appointmentToken
    ? normalizeCode(input.appointmentToken, 32)
    : '';

  const payload: Record<string, unknown> = {
    billNumber,
    patientId: patient.id,
    patientUhid: patient.uhid,
    patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
    patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
    doctorName: clampStr(input.doctorName || patient.assignedDoctorName || '', 100),
    billDate,
    items: cleanedItems,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    discountReason: cleanDiscountReason,
    taxPercent: totals.taxPercent,
    taxAmount: totals.taxAmount,
    grandTotal: totals.grandTotal,
    amountPaid: settlement.amountPaid,
    balanceDue: settlement.balanceDue,
    paymentMethod: input.paymentMethod,
    paymentStatus: input.paymentStatus,
    paymentReference: cleanPaymentRef,
    notes: clampStr(input.notes || '', 300),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanAppointmentId) {
    payload.appointmentId = cleanAppointmentId;
    payload.appointmentToken = cleanAppointmentToken;
  }
  if (input.autoGenerated !== undefined) {
    payload.autoGenerated = Boolean(input.autoGenerated);
  }

  try {
    await setDoc(doc(db, 'bills', billId), payload);
    await saveItemPricesFromBill(actor, cleanedItems);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: input.autoGenerated ? 'BILL_AUTO_GENERATED' : 'BILL_CREATED',
      resourceType: 'bills',
      resourceId: billId,
      summary: `${input.autoGenerated ? 'Auto-generated' : 'Created'} invoice ${billNumber} for ${patient.uhid} (Total: ${totals.grandTotal.toFixed(2)}, ${input.paymentStatus.toUpperCase()})`,
    });
    return {
      id: billId,
      billNumber,
      patientId: patient.id,
      patientUhid: patient.uhid,
      patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
      patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
      doctorName: clampStr(input.doctorName || patient.assignedDoctorName || '', 100),
      billDate,
      items: cleanedItems,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      discountReason: cleanDiscountReason,
      taxPercent: totals.taxPercent,
      taxAmount: totals.taxAmount,
      grandTotal: totals.grandTotal,
      amountPaid: settlement.amountPaid,
      balanceDue: settlement.balanceDue,
      paymentMethod: input.paymentMethod,
      paymentStatus: input.paymentStatus,
      paymentReference: cleanPaymentRef,
      appointmentId: cleanAppointmentId || undefined,
      appointmentToken: cleanAppointmentToken || undefined,
      autoGenerated: input.autoGenerated,
      notes: clampStr(input.notes || '', 300),
      createdBy: actor.uid,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bills/${billId}`);
  }
}

export async function updateBillDetails(
  actor: { uid: string; name: string; role: UserRole },
  bill: BillRecord,
  updates: {
    items: BillLineItem[];
    discountAmount: number;
    discountReason?: string;
    taxPercent: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    amountPaid?: number;
    paymentReference?: string;
    notes: string;
  },
): Promise<BillRecord> {
  const cleanedItems = sanitizeBillLineItems(updates.items);
  const totals = calculateBillTotals(cleanedItems, updates.discountAmount, updates.taxPercent);
  const settlement = computeBillSettlement(
    totals.grandTotal,
    updates.paymentStatus,
    updates.amountPaid ?? bill.amountPaid,
  );
  const cleanNotes = clampStr(updates.notes || '', 300);
  const cleanDiscountReason = clampStr(updates.discountReason ?? bill.discountReason ?? '', 120);
  const cleanPaymentRef = clampStr(updates.paymentReference ?? bill.paymentReference ?? '', 64);

  try {
    await updateDoc(doc(db, 'bills', bill.id), {
      items: cleanedItems,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      discountReason: cleanDiscountReason,
      taxPercent: totals.taxPercent,
      taxAmount: totals.taxAmount,
      grandTotal: totals.grandTotal,
      amountPaid: settlement.amountPaid,
      balanceDue: settlement.balanceDue,
      paymentMethod: updates.paymentMethod,
      paymentStatus: updates.paymentStatus,
      paymentReference: cleanPaymentRef,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });

    await saveItemPricesFromBill(actor, cleanedItems);

    const finalizedFromDraft = bill.paymentStatus === 'draft' && updates.paymentStatus !== 'draft';
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: finalizedFromDraft ? 'BILL_FINALIZED' : 'BILL_UPDATED',
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `${finalizedFromDraft ? 'Finalized draft bill' : 'Updated bill'} ${bill.billNumber} (${bill.patientUhid}) — Total ${totals.grandTotal.toFixed(2)}, ${updates.paymentStatus.toUpperCase()}`,
    });

    return {
      ...bill,
      items: cleanedItems,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      discountReason: cleanDiscountReason,
      taxPercent: totals.taxPercent,
      taxAmount: totals.taxAmount,
      grandTotal: totals.grandTotal,
      amountPaid: settlement.amountPaid,
      balanceDue: settlement.balanceDue,
      paymentMethod: updates.paymentMethod,
      paymentStatus: updates.paymentStatus,
      paymentReference: cleanPaymentRef,
      notes: cleanNotes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bills/${bill.id}`);
  }
}

export async function collectBillPayment(
  actor: { uid: string; name: string; role: UserRole },
  bill: BillRecord,
  input: {
    addedAmount: number;
    paymentMethod: PaymentMethod;
    paymentReference?: string;
    notes?: string;
  },
): Promise<BillRecord> {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const previouslyPaid = getEffectiveBillPaid(bill);
  const grandTotal = Math.max(0, Number(bill.grandTotal) || 0);
  const added = Math.max(0, Number(input.addedAmount) || 0);
  const newPaid = round2(Math.min(grandTotal, previouslyPaid + added));
  const newBalance = round2(Math.max(0, grandTotal - newPaid));
  const newStatus: PaymentStatus = newBalance <= 0.005 ? 'paid' : newPaid > 0 ? 'partial' : 'pending';
  const cleanRef = clampStr(input.paymentReference ?? bill.paymentReference ?? '', 64);
  const cleanNotes = clampStr(input.notes ?? bill.notes ?? '', 300);

  try {
    await updateDoc(doc(db, 'bills', bill.id), {
      amountPaid: newPaid,
      balanceDue: newBalance <= 0.005 ? 0 : newBalance,
      paymentMethod: input.paymentMethod,
      paymentStatus: newStatus,
      paymentReference: cleanRef,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'BILL_PAYMENT_COLLECTED',
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `Collected ${added.toFixed(2)} via ${input.paymentMethod.toUpperCase()} on ${bill.billNumber} (Status: ${newStatus.toUpperCase()}, Balance: ${newBalance.toFixed(2)})`,
    });
    return {
      ...bill,
      amountPaid: newPaid,
      balanceDue: newBalance <= 0.005 ? 0 : newBalance,
      paymentMethod: input.paymentMethod,
      paymentStatus: newStatus,
      paymentReference: cleanRef,
      notes: cleanNotes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bills/${bill.id}`);
  }
}

export async function refundBill(
  actor: { uid: string; name: string; role: UserRole },
  bill: BillRecord,
  input: {
    refundAmount: number;
    refundReason: string;
    refundMethod: PaymentMethod;
    notes?: string;
  },
): Promise<BillRecord> {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const maxRefundable = Math.max(getEffectiveBillPaid(bill), bill.grandTotal || 0);
  const refundAmount = round2(
    Math.min(maxRefundable, Math.max(0, Number(input.refundAmount) || 0)),
  );
  const refundReason = clampStr(input.refundReason || 'Patient refund requested', 200);
  const refundDate = getTodayIsoDate();
  const cleanNotes = clampStr(input.notes ?? bill.notes ?? '', 300);

  try {
    await updateDoc(doc(db, 'bills', bill.id), {
      paymentStatus: 'refunded' as PaymentStatus,
      refundAmount,
      refundReason,
      refundDate,
      refundMethod: input.refundMethod,
      balanceDue: 0,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'BILL_REFUNDED',
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `Refunded ${refundAmount.toFixed(2)} via ${input.refundMethod.toUpperCase()} on ${bill.billNumber} (${refundReason})`,
    });
    return {
      ...bill,
      paymentStatus: 'refunded',
      refundAmount,
      refundReason,
      refundDate,
      refundMethod: input.refundMethod,
      balanceDue: 0,
      notes: cleanNotes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bills/${bill.id}`);
  }
}

export async function autoGenerateInvoiceForAppointment(
  actor: { uid: string; name: string; role: UserRole },
  appointment: AppointmentRecord,
  patient: PatientRecord,
  clinicSettings: ClinicSettingsRecord,
  doctorRecord?: StaffRoleRecord,
): Promise<{ billId: string; billNumber: string; alreadyExisted: boolean }> {
  if (appointment.billId && appointment.billNumber) {
    return {
      billId: appointment.billId,
      billNumber: appointment.billNumber,
      alreadyExisted: true,
    };
  }

  const [billTemplate, priceMap] = await Promise.all([
    fetchDocumentTemplate('bill'),
    fetchItemPriceMap(),
  ]);

  const consultLabel =
    appointment.visitType === 'Emergency'
      ? 'Emergency Consultation'
      : appointment.visitType === 'Follow-up'
        ? 'Follow-up Consultation'
        : appointment.visitType === 'Procedure'
          ? 'Procedure Consultation'
          : 'OPD Consultation';

  const savedFee = lookupSavedItemPrice(consultLabel, priceMap, 0);
  const fallbackFee =
    (doctorRecord?.consultationFee && doctorRecord.consultationFee > 0
      ? doctorRecord.consultationFee
      : savedFee > 0
        ? savedFee
        : clinicSettings.defaultConsultationFee ?? 500);

  const items: BillLineItem[] = [
    {
      description: appointment.doctorName
        ? `${consultLabel} — ${appointment.doctorName}`
        : consultLabel,
      quantity: 1,
      unitPrice: fallbackFee,
      category: 'consultation',
    },
  ];

  const created = await createBill(actor, patient, {
    billPrefix: billTemplate.billPrefix || 'INV',
    doctorName: appointment.doctorName || patient.assignedDoctorName || '',
    billDate: getTodayIsoDate(),
    items,
    discountAmount: 0,
    taxPercent: billTemplate.defaultTaxPercent || 0,
    paymentMethod: 'upi',
    paymentStatus: 'pending',
    appointmentId: appointment.id,
    appointmentToken: appointment.tokenNumber,
    autoGenerated: true,
    notes: `Auto-generated invoice at check-out for token ${appointment.tokenNumber} (${appointment.visitType}).`,
  });

  // Link billId and billNumber onto appointment
  try {
    await updateDoc(doc(db, 'appointments', appointment.id), {
      billId: created.id,
      billNumber: created.billNumber,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not link auto-generated bill onto appointment:', error);
  }

  return {
    billId: created.id,
    billNumber: created.billNumber,
    alreadyExisted: false,
  };
}

export async function updateBillPayment(
  actor: { uid: string; name: string; role: UserRole },
  bill: BillRecord,
  updates: {
    paymentStatus: PaymentStatus;
    paymentMethod: PaymentMethod;
    paymentReference?: string;
    notes?: string;
  },
): Promise<void> {
  const settlement = computeBillSettlement(
    bill.grandTotal,
    updates.paymentStatus,
    updates.paymentStatus === 'paid' ? bill.grandTotal : bill.amountPaid,
  );
  try {
    await updateDoc(doc(db, 'bills', bill.id), {
      paymentStatus: updates.paymentStatus,
      paymentMethod: updates.paymentMethod,
      amountPaid: settlement.amountPaid,
      balanceDue: settlement.balanceDue,
      paymentReference: clampStr(updates.paymentReference ?? bill.paymentReference ?? '', 64),
      notes: clampStr(updates.notes ?? bill.notes ?? '', 300),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'BILL_PAYMENT_UPDATED',
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `Updated ${bill.billNumber} payment to ${updates.paymentStatus.toUpperCase()} (${updates.paymentMethod.toUpperCase()})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bills/${bill.id}`);
  }
}

export async function deleteBillRecord(
  actor: { uid: string; name: string; role: UserRole },
  bill: BillRecord,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bills', bill.id));
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'BILL_DELETED',
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `Deleted bill ${bill.billNumber} (${bill.patientUhid})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bills/${bill.id}`);
  }
}

// =============================================================================
// Doctor Leaves & Clinic Holidays (Schedule Blocks)
// =============================================================================

export async function fetchScheduleBlocks(role: UserRole): Promise<ScheduleBlockRecord[]> {
  const path = 'scheduleBlocks';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('active', '==', true), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as ScheduleBlockRecord)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  } catch {
    return [];
  }
}

export async function createScheduleBlock(
  actor: { uid: string; name: string; role: UserRole },
  input: {
    blockType: ScheduleBlockType;
    doctorId?: string;
    doctorName?: string;
    startDate: string;
    endDate?: string;
    title: string;
    notes?: string;
  },
): Promise<ScheduleBlockRecord> {
  const blockId = generateSafeDocId('blk');
  const startDate = PATTERNS.date.test(input.startDate) ? input.startDate : getTodayIsoDate();
  const rawEnd = input.endDate && PATTERNS.date.test(input.endDate) ? input.endDate : startDate;
  const endDate = rawEnd >= startDate ? rawEnd : startDate;
  const isHoliday = input.blockType === 'clinic-holiday';
  const doctorId = isHoliday ? '' : sanitizeId(input.doctorId || actor.uid);
  const doctorName = isHoliday ? 'All Clinic' : clampStr(input.doctorName || actor.name, 100);
  const title =
    clampStr(input.title || '', 120) || (isHoliday ? 'Clinic Holiday' : 'Doctor Leave');
  const notes = clampStr(input.notes || '', 300);

  const payload = {
    blockType: input.blockType,
    doctorId,
    doctorName,
    startDate,
    endDate,
    title,
    notes,
    active: true,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'scheduleBlocks', blockId), payload);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: isHoliday ? 'CLINIC_HOLIDAY_ADDED' : 'DOCTOR_LEAVE_ADDED',
      resourceType: 'scheduleBlocks',
      resourceId: blockId,
      summary: `Configured ${isHoliday ? 'clinic holiday' : `leave for ${doctorName}`}: ${title} (${startDate} to ${endDate})`,
    });
    return { id: blockId, ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `scheduleBlocks/${blockId}`);
  }
}

export async function deleteScheduleBlock(
  actor: { uid: string; name: string; role: UserRole },
  block: ScheduleBlockRecord,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'scheduleBlocks', block.id));
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'SCHEDULE_BLOCK_DELETED',
      resourceType: 'scheduleBlocks',
      resourceId: block.id,
      summary: `Removed schedule block "${block.title}" (${block.startDate} to ${block.endDate})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `scheduleBlocks/${block.id}`);
  }
}

export function findScheduleConflict(
  blocks: ScheduleBlockRecord[],
  doctorId: string,
  dateIso: string,
): ScheduleBlockRecord | null {
  if (!dateIso) return null;
  for (const b of blocks) {
    if (!b.active) continue;
    if (dateIso < b.startDate || dateIso > b.endDate) continue;
    if (b.blockType === 'clinic-holiday') return b;
    if (b.blockType === 'doctor-leave' && doctorId && b.doctorId === doctorId) return b;
  }
  return null;
}

// =============================================================================
// Appointments & Consultation Queue (Appointment-Wise Workflow)
// =============================================================================

export function formatCurrentTimeLabel(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getPriorityRank(priority?: AppointmentPriority): number {
  if (priority === 'emergency') return 0;
  if (priority === 'urgent') return 1;
  return 2;
}

export function generateAppointmentToken(
  appointmentDate: string,
  existingAppointments: AppointmentRecord[],
  prefix: 'APT' | 'EMG' | 'WLK' | 'REF' | 'WL' = 'APT',
): string {
  const sameDay = existingAppointments.filter(
    (a) => a.appointmentDate === appointmentDate && a.tokenNumber.startsWith(`${prefix}-`),
  );
  let maxNum = 0;
  for (const a of sameDay) {
    const match = a.tokenNumber.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const existingTokens = new Set(
    existingAppointments
      .filter((a) => a.appointmentDate === appointmentDate)
      .map((a) => a.tokenNumber),
  );
  let seq = maxNum + 1;
  let token = `${prefix}-${String(seq).padStart(3, '0')}`;
  while (existingTokens.has(token)) {
    seq += 1;
    token = `${prefix}-${String(seq).padStart(3, '0')}`;
  }
  return token;
}

export function generateReferralToken(
  appointmentDate: string,
  existingAppointments: AppointmentRecord[],
): string {
  return generateAppointmentToken(appointmentDate, existingAppointments, 'REF');
}

export function checkDuplicateAppointment(
  existingAppointments: AppointmentRecord[],
  candidate: {
    patientId: string;
    doctorId: string;
    appointmentDate: string;
    timeSlot: string;
    excludeAppointmentId?: string;
  },
): {
  exactPatientDuplicate: AppointmentRecord | null;
  sameDayDoctorDuplicate: AppointmentRecord | null;
  slotTakenByOther: AppointmentRecord | null;
} {
  const activeSameDay = existingAppointments.filter(
    (a) =>
      a.appointmentDate === candidate.appointmentDate &&
      a.status !== 'cancelled' &&
      (!candidate.excludeAppointmentId || a.id !== candidate.excludeAppointmentId),
  );

  const normSlot = (candidate.timeSlot || '').trim().toLowerCase();
  const isFlexibleSlot =
    !normSlot || normSlot === 'walk-in' || normSlot === 'referral' || normSlot === 'emergency';

  const exactPatientDuplicate =
    activeSameDay.find(
      (a) =>
        a.patientId === candidate.patientId &&
        a.doctorId === candidate.doctorId &&
        !isFlexibleSlot &&
        (a.timeSlot || '').trim().toLowerCase() === normSlot,
    ) || null;

  const sameDayDoctorDuplicate =
    activeSameDay.find(
      (a) =>
        a.patientId === candidate.patientId &&
        a.doctorId === candidate.doctorId &&
        a.status !== 'completed',
    ) || null;

  const slotTakenByOther =
    !isFlexibleSlot && candidate.doctorId
      ? activeSameDay.find(
          (a) =>
            a.doctorId === candidate.doctorId &&
            a.patientId !== candidate.patientId &&
            a.status !== 'waitlisted' &&
            (a.timeSlot || '').trim().toLowerCase() === normSlot,
        ) || null
      : null;

  return { exactPatientDuplicate, sameDayDoctorDuplicate, slotTakenByOther };
}

export function getDoctorDailyCapacity(
  existingAppointments: AppointmentRecord[],
  doctorId: string,
  appointmentDate: string,
  doctorLimit?: number,
  clinicDefaultLimit: number = 30,
): { bookedCount: number; limit: number; remaining: number; isFull: boolean } {
  const limitVal =
    doctorLimit && doctorLimit > 0 ? doctorLimit : Math.max(1, clinicDefaultLimit || 30);
  const bookedCount = existingAppointments.filter(
    (a) =>
      a.appointmentDate === appointmentDate &&
      a.doctorId === doctorId &&
      a.status !== 'cancelled' &&
      a.status !== 'waitlisted',
  ).length;
  const remaining = Math.max(0, limitVal - bookedCount);
  return { bookedCount, limit: limitVal, remaining, isFull: bookedCount >= limitVal };
}

export function computeEstimatedWaitMinutes(
  appointmentsForDay: AppointmentRecord[],
  target: AppointmentRecord,
  avgConsultMinutes: number = 15,
): number {
  if (
    target.status === 'completed' ||
    target.status === 'cancelled' ||
    target.status === 'in-consultation'
  ) {
    return 0;
  }
  const activeQueue = appointmentsForDay
    .filter(
      (a) =>
        a.appointmentDate === target.appointmentDate &&
        a.doctorId === target.doctorId &&
        (a.status === 'in-consultation' ||
          a.status === 'checked-in' ||
          a.status === 'scheduled' ||
          a.status === 'waitlisted'),
    )
    .sort((a, b) => {
      const statusRank = (s: AppointmentStatus) =>
        s === 'in-consultation'
          ? 0
          : s === 'checked-in'
            ? 1
            : s === 'scheduled'
              ? 2
              : 3;
      const sr = statusRank(a.status) - statusRank(b.status);
      if (sr !== 0) return sr;
      const pr = getPriorityRank(a.priority) - getPriorityRank(b.priority);
      if (pr !== 0) return pr;
      return a.tokenNumber.localeCompare(b.tokenNumber);
    });

  const idx = activeQueue.findIndex((a) => a.id === target.id);
  if (idx <= 0) {
    return target.priority === 'emergency' ? 0 : Math.max(0, idx) * avgConsultMinutes;
  }
  const safeAvg = Math.max(5, Math.min(120, Number(avgConsultMinutes) || 15));
  return idx * safeAvg;
}

export function generateRecurringDates(
  startDateIso: string,
  rule: RecurrenceRule,
  count: number,
): string[] {
  const safeStart = PATTERNS.date.test(startDateIso) ? startDateIso : getTodayIsoDate();
  if (rule === 'none' || count <= 1) return [safeStart];
  const safeCount = Math.max(1, Math.min(12, Math.round(count)));
  const [y, m, d] = safeStart.split('-').map((n) => parseInt(n, 10));
  const dates: string[] = [];

  for (let i = 0; i < safeCount; i++) {
    const dt = new Date(y, m - 1, d);
    if (rule === 'daily') {
      dt.setDate(dt.getDate() + i);
    } else if (rule === 'weekly') {
      dt.setDate(dt.getDate() + i * 7);
    } else if (rule === 'biweekly') {
      dt.setDate(dt.getDate() + i * 14);
    } else if (rule === 'monthly') {
      dt.setMonth(dt.getMonth() + i);
    }
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate(),
    ).padStart(2, '0')}`;
    dates.push(iso);
  }
  return dates;
}

const SPECIALTY_SYNONYM_GROUPS: string[][] = [
  ['general medicine', 'internal medicine', 'general physician', 'physician', 'medicine', 'gp', 'family medicine'],
  ['cardiology', 'cardiologist', 'cardiac', 'cardio', 'heart'],
  ['endocrinology', 'endocrinologist', 'diabetology', 'diabetologist', 'diabetes', 'diabetic', 'sugar', 'endocrine'],
  ['orthopedics', 'orthopaedics', 'orthopedic', 'orthopaedic', 'ortho', 'bone', 'joint', 'spine'],
  ['neurology', 'neurologist', 'neuro', 'brain', 'nerve'],
  ['dermatology', 'dermatologist', 'derma', 'skin', 'cosmetology'],
  ['ent', 'otolaryngology', 'otolaryngologist', 'ear', 'nose', 'throat'],
  ['ophthalmology', 'ophthalmologist', 'opthal', 'eye', 'vision', 'retina'],
  ['gynecology', 'gynaecology', 'gynecologist', 'gynaecologist', 'gynae', 'gynec', 'obstetrics', 'obstetrician', 'obg', 'obgyn', 'maternity'],
  ['pediatrics', 'paediatrics', 'pediatrician', 'paediatrician', 'pediatric', 'paediatric', 'child', 'neonatology'],
  ['gastroenterology', 'gastroenterologist', 'gastro', 'liver', 'hepatology'],
  ['pulmonology', 'pulmonologist', 'pulmo', 'chest', 'respiratory', 'lung'],
  ['nephrology', 'nephrologist', 'nephro', 'kidney', 'renal'],
  ['urology', 'urologist', 'uro', 'urinary'],
  ['psychiatry', 'psychiatrist', 'psych', 'mental', 'psychology', 'psychologist'],
  ['general surgery', 'surgery', 'surgeon', 'surgical'],
  ['physiotherapy', 'physiotherapist', 'physio', 'rehab', 'rehabilitation'],
  ['dental', 'dentistry', 'dentist', 'orthodontics', 'oral'],
  ['radiology', 'radiologist', 'imaging', 'sonography', 'ultrasound'],
  ['pathology', 'pathologist', 'laboratory'],
  ['oncology', 'oncologist', 'cancer'],
];

const DEPT_STOP_WORDS = new Set([
  'and',
  'of',
  'the',
  'dept',
  'department',
  'unit',
  'clinic',
  'center',
  'centre',
  'specialist',
  'doctor',
  'dr',
  'queue',
  'opd',
  'care',
  'consultant',
]);

function extractDepartmentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !DEPT_STOP_WORDS.has(t));
}

function getSpecialtyGroupIndices(text: string): Set<number> {
  const cleaned = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const tokens = extractDepartmentTokens(text);
  const groups = new Set<number>();
  SPECIALTY_SYNONYM_GROUPS.forEach((keywords, idx) => {
    for (const kw of keywords) {
      if (kw.includes(' ')) {
        if (cleaned.includes(` ${kw} `)) {
          groups.add(idx);
          break;
        }
      } else if (
        tokens.some(
          (tok) =>
            tok === kw ||
            (kw.length >= 5 && tok.startsWith(kw.slice(0, 5))) ||
            (tok.length >= 5 && kw.startsWith(tok.slice(0, 5))),
        )
      ) {
        groups.add(idx);
        break;
      }
    }
  });
  return groups;
}

export function departmentTextsMatch(a?: string, b?: string): boolean {
  const normA = (a || '').trim().toLowerCase();
  const normB = (b || '').trim().toLowerCase();
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // Canonical medical specialty group match (e.g. Cardiologist <-> Cardiology, Eye <-> Ophthalmology)
  const groupsA = getSpecialtyGroupIndices(normA);
  const groupsB = getSpecialtyGroupIndices(normB);
  for (const g of groupsA) {
    if (groupsB.has(g)) return true;
  }

  // Meaningful word or 5-character stem match (e.g. Dermatologist <-> Dermatology, Custom Depts)
  const tokensA = extractDepartmentTokens(normA);
  const tokensB = extractDepartmentTokens(normB);
  for (const ta of tokensA) {
    for (const tb of tokensB) {
      if (ta === tb) return true;
      if (ta.length >= 5 && tb.length >= 5 && ta.slice(0, 5) === tb.slice(0, 5)) {
        return true;
      }
      if (ta.length >= 4 && tb.length >= 4 && (ta.includes(tb) || tb.includes(ta))) {
        return true;
      }
    }
  }
  return false;
}

export function departmentMatchesDoctor(
  targetDepartment?: string,
  doctorDepartment?: string,
  doctorSpecialization?: string,
): boolean {
  if (!targetDepartment || !targetDepartment.trim()) return false;
  return (
    departmentTextsMatch(targetDepartment, doctorDepartment) ||
    departmentTextsMatch(targetDepartment, doctorSpecialization)
  );
}

export function doctorNamesMatch(a?: string, b?: string): boolean {
  const normalize = (val?: string) =>
    (val || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/^dr\.?\s+/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const na = normalize(a);
  const nb = normalize(b);
  return na.length >= 2 && na === nb;
}

export function resolveReferralTarget(
  clinicDoctors: StaffRoleRecord[],
  referralDoctorId?: string,
  referralDoctor?: string,
  referralDepartment?: string,
): {
  doctorId: string;
  doctorName: string;
  department: string;
  displayDoctorLabel: string;
  matchedDoctorUid: string;
} {
  const activeDoctors = clinicDoctors.filter((d) => d.role === 'doctor' && d.active);
  const cleanDocId = (referralDoctorId || '').trim();
  const cleanDocName = clampStr(referralDoctor || '', 120);
  const cleanDept = clampStr(referralDepartment || '', 100);

  // 1. Exact clinic doctor UID match
  let matchedDoc = cleanDocId
    ? activeDoctors.find((d) => d.uid === cleanDocId)
    : undefined;

  // 2. Fallback: match typed/selected doctor name (with or without "Dr." or "(Department)")
  if (!matchedDoc && cleanDocName) {
    matchedDoc = activeDoctors.find((d) => doctorNamesMatch(cleanDocName, d.displayName));
  }

  if (matchedDoc) {
    const dept = cleanDept || matchedDoc.department || matchedDoc.specialization || '';
    return {
      doctorId: sanitizeId(matchedDoc.uid),
      doctorName: clampStr(matchedDoc.displayName, 100),
      department: clampStr(dept, 100),
      displayDoctorLabel: clampStr(matchedDoc.displayName, 120),
      matchedDoctorUid: sanitizeId(matchedDoc.uid),
    };
  }

  // 3. Department-level referral: if exactly one active clinic doctor matches that department
  //    or specialization and no external specialist name was specified, assign directly to that doctor.
  if (cleanDept && !cleanDocName) {
    const deptLower = cleanDept.toLowerCase();
    let deptDoctors = activeDoctors.filter(
      (d) =>
        (d.department || '').trim().toLowerCase() === deptLower ||
        (d.specialization || '').trim().toLowerCase() === deptLower,
    );
    if (deptDoctors.length === 0) {
      deptDoctors = activeDoctors.filter((d) =>
        departmentMatchesDoctor(cleanDept, d.department, d.specialization),
      );
    }
    if (deptDoctors.length === 1) {
      return {
        doctorId: sanitizeId(deptDoctors[0].uid),
        doctorName: clampStr(deptDoctors[0].displayName, 100),
        department: clampStr(cleanDept, 100),
        displayDoctorLabel: clampStr(deptDoctors[0].displayName, 120),
        matchedDoctorUid: sanitizeId(deptDoctors[0].uid),
      };
    }
    const slug =
      cleanDept
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 60) || 'general';
    return {
      doctorId: sanitizeId(`dept_${slug}`),
      doctorName: clampStr(`${cleanDept} Queue`, 100),
      department: clampStr(cleanDept, 100),
      displayDoctorLabel: '',
      matchedDoctorUid: '',
    };
  }

  // 4. External specialist or department + custom specialist name
  const slug =
    (cleanDept || 'referral')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60) || 'referral';
  return {
    doctorId: sanitizeId(`dept_${slug}`),
    doctorName: clampStr(cleanDocName || `${cleanDept} Queue`, 100),
    department: clampStr(cleanDept || 'Specialist Referral', 100),
    displayDoctorLabel: cleanDocName,
    matchedDoctorUid: '',
  };
}

export async function fetchAppointments(
  role: UserRole,
  options?: {
    doctorId?: string;
    doctorName?: string;
    doctorDepartment?: string;
    doctorSpecialization?: string;
    patientId?: string;
    includeAllDoctors?: boolean;
  },
): Promise<AppointmentRecord[]> {
  const path = 'appointments';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(300))
      : role === 'patient' && options?.patientId
        ? query(collection(db, path), where('patientId', '==', sanitizeId(options.patientId)), limit(100))
        : query(
            collection(db, path),
            where('status', 'in', [
              'waitlisted',
              'scheduled',
              'checked-in',
              'in-consultation',
              'completed',
              'cancelled',
            ]),
            limit(300),
          );

    const snap = await getDocs(q);
    let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppointmentRecord);

    if (options?.patientId) {
      rows = rows.filter((a) => a.patientId === options.patientId);
    } else if (role === 'doctor' && options?.doctorId && !options?.includeAllDoctors) {
      rows = rows.filter((a) => {
        if (a.doctorId === options.doctorId) return true;
        if (options.doctorName && doctorNamesMatch(a.doctorName, options.doctorName)) {
          return true;
        }
        if (
          a.doctorId.startsWith('dept_') &&
          departmentMatchesDoctor(
            a.department || a.doctorName,
            options.doctorDepartment,
            options.doctorSpecialization,
          )
        ) {
          return true;
        }
        return false;
      });
    }

    return rows.sort((a, b) => {
      const dateCmp = b.appointmentDate.localeCompare(a.appointmentDate);
      if (dateCmp !== 0) return dateCmp;
      const prioCmp = getPriorityRank(a.priority) - getPriorityRank(b.priority);
      if (prioCmp !== 0) return prioCmp;
      return a.tokenNumber.localeCompare(b.tokenNumber);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAppointment(
  actor: { uid: string; name: string; role: UserRole },
  patient: PatientRecord,
  input: {
    doctorId?: string;
    doctorName?: string;
    department?: string;
    appointmentDate?: string;
    timeSlot?: string;
    visitType?: AppointmentVisitType;
    status?: AppointmentStatus;
    priority?: AppointmentPriority;
    isWalkIn?: boolean;
    checkedInAt?: string;
    estimatedWaitMinutes?: number;
    autoConfirm?: boolean;
    confirmationChannel?: CommunicationChannel;
    recurrenceRule?: RecurrenceRule;
    recurrenceSeriesId?: string;
    reason?: string;
    referredByName?: string;
    referredFromRx?: string;
    existingAppointments?: AppointmentRecord[];
  },
): Promise<AppointmentRecord> {
  const appointmentId = generateSafeDocId('apt');
  const appointmentDate =
    input.appointmentDate && PATTERNS.date.test(input.appointmentDate)
      ? input.appointmentDate
      : getTodayIsoDate();
  const priority: AppointmentPriority =
    input.priority || (input.visitType === 'Emergency' ? 'emergency' : 'normal');
  const visitType: AppointmentVisitType =
    input.visitType || (priority === 'emergency' ? 'Emergency' : input.isWalkIn ? 'Walk-in' : 'OPD');
  const status: AppointmentStatus =
    input.status || (priority === 'emergency' || input.isWalkIn ? 'checked-in' : 'scheduled');

  const tokenPrefix: 'APT' | 'EMG' | 'WLK' | 'REF' | 'WL' =
    status === 'waitlisted'
      ? 'WL'
      : priority === 'emergency' || visitType === 'Emergency'
        ? 'EMG'
        : visitType === 'Referral'
          ? 'REF'
          : input.isWalkIn || visitType === 'Walk-in'
            ? 'WLK'
            : 'APT';

  const tokenNumber = generateAppointmentToken(
    appointmentDate,
    input.existingAppointments || [],
    tokenPrefix,
  );
  const doctorId = sanitizeId(input.doctorId || patient.assignedDoctorId || actor.uid);
  const doctorName = clampStr(input.doctorName || patient.assignedDoctorName || '', 100);
  const department = clampStr(input.department || '', 100);
  const timeSlot =
    clampStr(
      input.timeSlot ||
        (priority === 'emergency'
          ? 'Emergency'
          : visitType === 'Referral'
            ? 'Referral'
            : 'Walk-in'),
      32,
    ) || 'Walk-in';
  const reason = clampStr(input.reason || '', 300);
  const referredByName = clampStr(input.referredByName || '', 100);
  const referredFromRx = input.referredFromRx ? normalizeCode(input.referredFromRx, 32) : '';
  const nowLabel = formatCurrentTimeLabel();
  const checkedInAt =
    input.checkedInAt !== undefined
      ? clampStr(input.checkedInAt, 32)
      : status === 'checked-in' || status === 'in-consultation'
        ? nowLabel
        : '';
  const shouldAutoConfirm =
    input.autoConfirm !== false && status !== 'waitlisted' && status !== 'cancelled';
  const confirmationStatus: ConfirmationStatus = shouldAutoConfirm ? 'confirmed' : 'pending';
  const confirmationChannel: CommunicationChannel = shouldAutoConfirm
    ? input.confirmationChannel || 'whatsapp'
    : 'none';
  const confirmedAt = shouldAutoConfirm ? nowLabel : '';
  const recurrenceRule: RecurrenceRule = input.recurrenceRule || 'none';
  const recurrenceSeriesId = input.recurrenceSeriesId ? sanitizeId(input.recurrenceSeriesId) : '';
  const isWalkIn = Boolean(input.isWalkIn || visitType === 'Walk-in');
  const estimatedWaitMinutes = Math.round(
    clampNumber(Number(input.estimatedWaitMinutes ?? 0), 0, 1440, 0),
  );

  const payload: Record<string, unknown> = {
    tokenNumber,
    patientId: patient.id,
    patientUhid: patient.uhid,
    patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
    patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
    doctorId,
    doctorName,
    department,
    appointmentDate,
    timeSlot,
    visitType,
    status,
    priority,
    isWalkIn,
    checkedInAt,
    consultStartedAt: status === 'in-consultation' ? nowLabel : '',
    checkedOutAt: '',
    estimatedWaitMinutes,
    confirmationStatus,
    confirmationChannel,
    confirmedAt,
    recurrenceRule,
    recurrenceSeriesId,
    billId: '',
    billNumber: '',
    reason,
    prescriptionId: '',
    rxNumber: '',
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (referredByName) {
    payload.referredByName = referredByName;
  }
  if (referredFromRx) {
    payload.referredFromRx = referredFromRx;
  }

  try {
    await setDoc(doc(db, 'appointments', appointmentId), payload);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action:
        priority === 'emergency'
          ? 'EMERGENCY_APPOINTMENT_BOOKED'
          : status === 'waitlisted'
            ? 'WAITLIST_ADDED'
            : visitType === 'Referral'
              ? 'REFERRAL_QUEUED'
              : shouldAutoConfirm
                ? 'APPOINTMENT_AUTO_CONFIRMED'
                : 'APPOINTMENT_BOOKED',
      resourceType: 'appointments',
      resourceId: appointmentId,
      summary: `${priority === 'emergency' ? 'EMERGENCY ' : ''}${status === 'waitlisted' ? 'Waitlisted' : visitType === 'Referral' ? 'Referred' : 'Booked'} ${tokenNumber} for ${patient.uhid} on ${appointmentDate} (${timeSlot})${doctorName ? ` → ${doctorName}` : ''}`,
    });
    return {
      id: appointmentId,
      tokenNumber,
      patientId: patient.id,
      patientUhid: patient.uhid,
      patientName: clampStr(patient.fullName, FIELD_LIMITS.fullNameMax) || 'Walk-in Patient',
      patientMobile: clampStr(patient.mobile || '', FIELD_LIMITS.mobileMax),
      doctorId,
      doctorName,
      department,
      appointmentDate,
      timeSlot,
      visitType,
      status,
      priority,
      isWalkIn,
      checkedInAt,
      consultStartedAt: status === 'in-consultation' ? nowLabel : '',
      checkedOutAt: '',
      estimatedWaitMinutes,
      confirmationStatus,
      confirmationChannel,
      confirmedAt,
      recurrenceRule,
      recurrenceSeriesId,
      billId: '',
      billNumber: '',
      reason,
      prescriptionId: '',
      rxNumber: '',
      referredByName: referredByName || undefined,
      referredFromRx: referredFromRx || undefined,
      createdBy: actor.uid,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${appointmentId}`);
  }
}

export async function createRecurringAppointments(
  actor: { uid: string; name: string; role: UserRole },
  patient: PatientRecord,
  input: {
    doctorId: string;
    doctorName: string;
    department: string;
    startDate: string;
    timeSlot: string;
    visitType: AppointmentVisitType;
    priority: AppointmentPriority;
    recurrenceRule: RecurrenceRule;
    occurrences: number;
    reason?: string;
    autoConfirm?: boolean;
    existingAppointments: AppointmentRecord[];
    scheduleBlocks: ScheduleBlockRecord[];
    clinicSettings: ClinicSettingsRecord;
    doctorLimit?: number;
  },
): Promise<{
  created: AppointmentRecord[];
  skipped: Array<{ date: string; reason: string }>;
}> {
  const dates = generateRecurringDates(input.startDate, input.recurrenceRule, input.occurrences);
  const seriesId = dates.length > 1 ? generateSafeDocId('rec') : '';
  const created: AppointmentRecord[] = [];
  const skipped: Array<{ date: string; reason: string }> = [];
  const workingAppointments = [...input.existingAppointments];

  for (const dateIso of dates) {
    const conflict = findScheduleConflict(input.scheduleBlocks, input.doctorId, dateIso);
    if (conflict && input.priority !== 'emergency') {
      skipped.push({
        date: dateIso,
        reason: `${conflict.blockType === 'clinic-holiday' ? 'Clinic Holiday' : 'Doctor Leave'}: ${conflict.title}`,
      });
      continue;
    }

    const dup = checkDuplicateAppointment(workingAppointments, {
      patientId: patient.id,
      doctorId: input.doctorId,
      appointmentDate: dateIso,
      timeSlot: input.timeSlot,
    });
    if (dup.exactPatientDuplicate || dup.sameDayDoctorDuplicate) {
      skipped.push({
        date: dateIso,
        reason: 'Duplicate appointment already booked for this patient & doctor',
      });
      continue;
    }
    if (dup.slotTakenByOther && input.priority !== 'emergency') {
      skipped.push({
        date: dateIso,
        reason: `Slot ${input.timeSlot} already taken`,
      });
      continue;
    }

    const cap = getDoctorDailyCapacity(
      workingAppointments,
      input.doctorId,
      dateIso,
      input.doctorLimit,
      input.clinicSettings.defaultDailyAppointmentLimit ?? 30,
    );
    const statusForDate: AppointmentStatus =
      cap.isFull && input.priority !== 'emergency' ? 'waitlisted' : 'scheduled';

    const apt = await createAppointment(actor, patient, {
      doctorId: input.doctorId,
      doctorName: input.doctorName,
      department: input.department,
      appointmentDate: dateIso,
      timeSlot: input.timeSlot,
      visitType: input.visitType,
      status: statusForDate,
      priority: input.priority,
      autoConfirm: input.autoConfirm,
      recurrenceRule: input.recurrenceRule,
      recurrenceSeriesId: seriesId,
      reason: input.reason,
      existingAppointments: workingAppointments,
    });
    created.push(apt);
    workingAppointments.push(apt);
  }

  return { created, skipped };
}

export async function updateAppointment(
  actor: { uid: string; name: string; role: UserRole },
  appointment: AppointmentRecord,
  updates: {
    doctorId?: string;
    doctorName?: string;
    department?: string;
    appointmentDate?: string;
    timeSlot?: string;
    visitType?: AppointmentVisitType;
    status?: AppointmentStatus;
    priority?: AppointmentPriority;
    checkedInAt?: string;
    consultStartedAt?: string;
    checkedOutAt?: string;
    estimatedWaitMinutes?: number;
    confirmationStatus?: ConfirmationStatus;
    confirmationChannel?: CommunicationChannel;
    confirmedAt?: string;
    billId?: string;
    billNumber?: string;
    reason?: string;
    prescriptionId?: string;
    rxNumber?: string;
  },
): Promise<void> {
  const path = `appointments/${appointment.id}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.status !== undefined) {
    patch.status = updates.status;
  }
  if (updates.priority !== undefined) {
    patch.priority = updates.priority;
  }
  if (updates.checkedInAt !== undefined) {
    patch.checkedInAt = clampStr(updates.checkedInAt, 32);
  }
  if (updates.consultStartedAt !== undefined) {
    patch.consultStartedAt = clampStr(updates.consultStartedAt, 32);
  }
  if (updates.checkedOutAt !== undefined) {
    patch.checkedOutAt = clampStr(updates.checkedOutAt, 32);
  }
  if (updates.reason !== undefined) {
    patch.reason = clampStr(updates.reason, 300);
  }
  if (updates.billId !== undefined) {
    patch.billId = updates.billId ? sanitizeId(updates.billId) : '';
  }
  if (updates.billNumber !== undefined) {
    patch.billNumber = updates.billNumber ? normalizeCode(updates.billNumber, 32) : '';
  }
  if (isAdminRole(actor.role) || actor.role === 'doctor') {
    if (updates.prescriptionId !== undefined) {
      patch.prescriptionId = updates.prescriptionId ? sanitizeId(updates.prescriptionId) : '';
    }
    if (updates.rxNumber !== undefined) {
      patch.rxNumber = updates.rxNumber ? normalizeCode(updates.rxNumber, 32) : '';
    }
    // Allow doctor claiming a department-queued referral (doctorId starts with dept_)
    if (
      actor.role === 'doctor' &&
      appointment.doctorId.startsWith('dept_') &&
      updates.doctorId !== undefined
    ) {
      patch.doctorId = sanitizeId(updates.doctorId);
      if (updates.doctorName !== undefined) {
        patch.doctorName = clampStr(updates.doctorName, 100);
      }
    }
  }
  if (isAdminRole(actor.role) || actor.role === 'receptionist') {
    if (updates.doctorId !== undefined) {
      patch.doctorId = sanitizeId(updates.doctorId);
    }
    if (updates.doctorName !== undefined) {
      patch.doctorName = clampStr(updates.doctorName, 100);
    }
    if (updates.department !== undefined) {
      patch.department = clampStr(updates.department, 100);
    }
    if (updates.appointmentDate !== undefined && PATTERNS.date.test(updates.appointmentDate)) {
      patch.appointmentDate = updates.appointmentDate;
    }
    if (updates.timeSlot !== undefined) {
      patch.timeSlot = clampStr(updates.timeSlot || 'Walk-in', 32) || 'Walk-in';
    }
    if (updates.visitType !== undefined) {
      patch.visitType = updates.visitType;
    }
    if (updates.estimatedWaitMinutes !== undefined) {
      patch.estimatedWaitMinutes = Math.round(
        clampNumber(Number(updates.estimatedWaitMinutes), 0, 1440, 0),
      );
    }
    if (updates.confirmationStatus !== undefined) {
      patch.confirmationStatus = updates.confirmationStatus;
    }
    if (updates.confirmationChannel !== undefined) {
      patch.confirmationChannel = updates.confirmationChannel;
    }
    if (updates.confirmedAt !== undefined) {
      patch.confirmedAt = clampStr(updates.confirmedAt, 32);
    }
  }

  try {
    await updateDoc(doc(db, 'appointments', appointment.id), patch);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action:
        updates.priority === 'emergency' && appointment.priority !== 'emergency'
          ? 'APPOINTMENT_ESCALATED_EMERGENCY'
          : updates.checkedOutAt && !appointment.checkedOutAt
            ? 'PATIENT_CHECKED_OUT'
            : updates.checkedInAt && !appointment.checkedInAt
              ? 'PATIENT_CHECKED_IN'
              : 'APPOINTMENT_UPDATED',
      resourceType: 'appointments',
      resourceId: appointment.id,
      summary: `Updated ${appointment.tokenNumber} (${appointment.patientUhid}) — status: ${(updates.status || appointment.status).toUpperCase()}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAppointment(
  actor: { uid: string; name: string; role: UserRole },
  appointment: AppointmentRecord,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'appointments', appointment.id));
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'APPOINTMENT_DELETED',
      resourceType: 'appointments',
      resourceId: appointment.id,
      summary: `Deleted appointment ${appointment.tokenNumber} (${appointment.patientUhid})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `appointments/${appointment.id}`);
  }
}


