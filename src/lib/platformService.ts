import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isValidLoginId,
  normalizeLoginId,
  OperationType,
  provisionStaffPasswordAccount,
} from './firebase';
import { generateSafeDocId, recordAuditLog, saveItemPrice } from './clinicService';
import {
  DEFAULT_CLINIC_ORG_ID,
  getAllowedNextStatuses,
  isAdminRole,
  isImagingRole,
  isLabRole,
  ORGANIZATION_TYPE_META,
} from './rbac';
import {
  FIELD_LIMITS,
  getOffsetIsoDate,
  getTodayIsoDate,
  type ClinicSettingsRecord,
  type CustomRoleRecord,
  type InvestigationCategory,
  type InvestigationLifecycleStatus,
  type InvestigationOrderItem,
  type InvestigationOrderRecord,
  type InvestigationPriority,
  type LabTestParameterDef,
  type MasterImagingRecord,
  type MasterLabTestRecord,
  type OrganizationRecord,
  type OrganizationServiceItem,
  type OrganizationType,
  type PatientCommunicationPrefs,
  type PatientRecord,
  type PermissionMatrix,
  type StaffRoleRecord,
  type UserRole,
} from '../types/clinic';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, FIELD_LIMITS.idMax);
  return cleaned || `id_${Date.now()}`;
}

function clampStr(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function normalizeCode(val: string, maxLen = 32): string {
  return (val || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
}

export interface ActorInfo {
  uid: string;
  name: string;
  role: UserRole;
  organizationId?: string;
}

// =============================================================================
// 1. Organisations & Diagnostic Centres
// =============================================================================

export async function fetchOrganizations(role: UserRole): Promise<OrganizationRecord[]> {
  const path = 'organizations';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as OrganizationRecord)
      .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function ensureDefaultClinicOrganization(
  actor: ActorInfo,
  clinicSettings: ClinicSettingsRecord,
): Promise<OrganizationRecord> {
  const ref = doc(db, 'organizations', DEFAULT_CLINIC_ORG_ID);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() } as OrganizationRecord;
    }
    const payload = {
      orgCode: normalizeCode(clinicSettings.clinicCode || 'CLN-MAIN', 24) || 'CLN-MAIN',
      name: clampStr(clinicSettings.clinicName || 'Clinic Script Studio', 120),
      type: 'clinic' as OrganizationType,
      logoUrl: '',
      registrationNumber: 'REG-CLN-001',
      address: clampStr(clinicSettings.address || '', 240),
      phone: clampStr(clinicSettings.phone || '', 24),
      email: clampStr(clinicSettings.email || '', 160),
      operatingHours: 'Mon–Sat 09:00–20:00',
      services: [
        {
          code: 'OPD-CONS',
          name: 'Outpatient Consultation',
          category: 'consultation',
          price: clinicSettings.defaultConsultationFee ?? 500,
          turnaroundHours: 1,
        },
      ],
      active: true,
      isDefault: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      id: DEFAULT_CLINIC_ORG_ID,
      ...payload,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizations/${DEFAULT_CLINIC_ORG_ID}`);
  }
}

export async function saveOrganization(
  actor: ActorInfo,
  existingId: string | undefined,
  input: {
    orgCode: string;
    name: string;
    type: OrganizationType;
    logoUrl?: string;
    registrationNumber?: string;
    address?: string;
    phone?: string;
    email?: string;
    operatingHours?: string;
    services?: OrganizationServiceItem[];
    active: boolean;
  },
): Promise<OrganizationRecord> {
  const docId = existingId ? sanitizeId(existingId) : generateSafeDocId('org');
  const path = `organizations/${docId}`;
  const prefix = ORGANIZATION_TYPE_META[input.type]?.codePrefix || 'ORG';
  const orgCode = normalizeCode(input.orgCode, 24) || `${prefix}-${Date.now().toString().slice(-4)}`;
  const cleanServices: OrganizationServiceItem[] = (input.services || [])
    .slice(0, 40)
    .map((s) => ({
      code: normalizeCode(s.code || 'SVC', 24) || 'SVC',
      name: clampStr(s.name, 120) || 'Diagnostic Service',
      category: clampStr(s.category || input.type, 64),
      price: Math.max(0, Math.min(1000000, Number(s.price) || 0)),
      turnaroundHours: Math.max(0, Math.min(720, Number(s.turnaroundHours) || 0)),
    }));

  try {
    const ref = doc(db, 'organizations', docId);
    const snap = await getDoc(ref);
    const baseData = {
      orgCode,
      name: clampStr(input.name, 120) || 'Healthcare Centre',
      type: input.type,
      logoUrl: clampStr(input.logoUrl || '', 300),
      registrationNumber: clampStr(input.registrationNumber || '', 64),
      address: clampStr(input.address || '', 240),
      phone: clampStr(input.phone || '', 24),
      email: clampStr(input.email || '', 160),
      operatingHours: clampStr(input.operatingHours || 'Mon–Sat 08:00–20:00', 120),
      services: cleanServices,
      active: Boolean(input.active),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, {
        ...baseData,
        isDefault: false,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: snap.exists() ? 'ORGANIZATION_UPDATED' : 'ORGANIZATION_CREATED',
      resourceType: 'organizations',
      resourceId: docId,
      summary: `${snap.exists() ? 'Updated' : 'Created'} ${ORGANIZATION_TYPE_META[input.type].label}: ${baseData.name} (${orgCode})`,
    });

    return {
      id: docId,
      ...baseData,
      isDefault: snap.exists() ? Boolean(snap.data().isDefault) : false,
      createdBy: snap.exists() ? String(snap.data().createdBy || actor.uid) : actor.uid,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =============================================================================
// 2. Custom Roles & Granular Permission Matrix
// =============================================================================

export async function fetchCustomRoles(role: UserRole): Promise<CustomRoleRecord[]> {
  const path = 'customRoles';
  try {
    const q = isAdminRole(role)
      ? query(collection(db, path), limit(60))
      : query(collection(db, path), where('active', '==', true), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as CustomRoleRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCustomRole(
  actor: ActorInfo,
  existingId: string | undefined,
  input: {
    name: string;
    description: string;
    baseRole: UserRole;
    permissions: PermissionMatrix;
    active: boolean;
  },
): Promise<CustomRoleRecord> {
  const docId = existingId ? sanitizeId(existingId) : generateSafeDocId('crole');
  const path = `customRoles/${docId}`;
  try {
    const ref = doc(db, 'customRoles', docId);
    const snap = await getDoc(ref);
    const baseData = {
      name: clampStr(input.name, 80) || 'Custom Role',
      description: clampStr(input.description, 240),
      baseRole: input.baseRole,
      permissions: input.permissions,
      active: Boolean(input.active),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, {
        ...baseData,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: snap.exists() ? 'CUSTOM_ROLE_UPDATED' : 'CUSTOM_ROLE_CREATED',
      resourceType: 'customRoles',
      resourceId: docId,
      summary: `${snap.exists() ? 'Updated' : 'Created'} custom role "${baseData.name}" (base: ${input.baseRole})`,
    });

    return {
      id: docId,
      ...baseData,
      createdBy: snap.exists() ? String(snap.data().createdBy || actor.uid) : actor.uid,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomRole(actor: ActorInfo, roleId: string): Promise<void> {
  const cleanId = sanitizeId(roleId);
  try {
    await deleteDoc(doc(db, 'customRoles', cleanId));
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'CUSTOM_ROLE_DELETED',
      resourceType: 'customRoles',
      resourceId: cleanId,
      summary: `Deleted custom role ${cleanId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customRoles/${cleanId}`);
  }
}

// =============================================================================
// 3. Multi-Role & Multi-Org Staff Creation + Patient Portal Provisioning
// =============================================================================

export async function saveEnhancedStaffUser(
  actor: ActorInfo,
  input: {
    mode: 'create_password' | 'upsert';
    uid?: string;
    loginId?: string;
    password?: string;
    displayName: string;
    primaryRole: UserRole;
    roles: UserRole[];
    customRoleIds: string[];
    organizationId: string;
    organizationIds: string[];
    specialization: string;
    department: string;
    qualification?: string;
    registrationNumber?: string;
    active: boolean;
    email: string;
    mobile: string;
    licenseNumber: string;
    dailyAppointmentLimit?: number;
    consultationFee?: number;
    patientId?: string;
    authMethod?: 'password' | 'google' | 'directory';
  },
): Promise<{ uid: string; loginId?: string }> {
  const normalizedRoles: UserRole[] = Array.from(
    new Set([input.primaryRole, ...(input.roles || [])]),
  ).slice(0, 8);
  const normalizedOrgIds = Array.from(
    new Set([input.organizationId || DEFAULT_CLINIC_ORG_ID, ...(input.organizationIds || [])].filter(Boolean)),
  ).slice(0, 10);
  const normalizedCustomRoleIds = Array.from(new Set(input.customRoleIds || [])).slice(0, 8);

  let targetUid = input.uid ? sanitizeId(input.uid) : generateSafeDocId('staff');
  let cleanLoginId = input.loginId ? normalizeLoginId(input.loginId) : '';
  let authMethod: 'password' | 'google' | 'directory' = input.authMethod || 'directory';

  if (input.mode === 'create_password') {
    if (!cleanLoginId || !isValidLoginId(cleanLoginId)) {
      throw new Error('Login User ID must be 3–40 chars (letters, numbers, dot, underscore, hyphen).');
    }
    if (!input.password || input.password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }
    targetUid = await provisionStaffPasswordAccount(cleanLoginId, input.password);
    authMethod = 'password';
  }

  const ref = doc(db, 'staffRoles', targetUid);
  try {
    const existingSnap = await getDoc(ref);
    const batch = writeBatch(db);
    const isAdminGrant = normalizedRoles.some((r) => isAdminRole(r));

    const staffPayload: Record<string, unknown> = {
      uid: targetUid,
      displayName: clampStr(input.displayName, FIELD_LIMITS.displayNameMax) || 'Staff User',
      role: input.primaryRole,
      roles: normalizedRoles,
      customRoleIds: normalizedCustomRoleIds,
      organizationId: normalizedOrgIds[0] || DEFAULT_CLINIC_ORG_ID,
      organizationIds: normalizedOrgIds,
      specialization: clampStr(input.specialization, 100),
      department: clampStr(input.department, 100),
      qualification: clampStr(input.qualification || '', 100),
      registrationNumber: clampStr(input.registrationNumber || '', 64),
      active: Boolean(input.active),
      authMethod,
      dailyAppointmentLimit: Math.max(0, Math.min(300, Math.round(input.dailyAppointmentLimit || 0))),
      consultationFee: Math.max(0, Math.min(100000, Math.round((input.consultationFee || 0) * 100) / 100)),
      updatedAt: serverTimestamp(),
    };

    if (cleanLoginId) {
      staffPayload.loginId = cleanLoginId;
    }
    if (input.patientId) {
      staffPayload.patientId = sanitizeId(input.patientId);
    }

    if (existingSnap.exists()) {
      batch.update(ref, staffPayload);
    } else {
      batch.set(ref, {
        ...staffPayload,
        createdAt: serverTimestamp(),
      });
    }

    const privRef = doc(db, 'staffPrivate', targetUid);
    batch.set(
      privRef,
      {
        uid: targetUid,
        email: clampStr(input.email, FIELD_LIMITS.emailMax),
        mobile: clampStr(input.mobile, 24),
        licenseNumber: clampStr(input.licenseNumber || input.registrationNumber || '', 64),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    const adminRef = doc(db, 'admins', targetUid);
    const adminSnap = await getDoc(adminRef);
    if (isAdminGrant && input.active && !adminSnap.exists()) {
      batch.set(adminRef, {
        uid: targetUid,
        grantedBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    } else if ((!isAdminGrant || !input.active) && adminSnap.exists() && targetUid !== actor.uid) {
      batch.delete(adminRef);
    }

    await batch.commit();

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: existingSnap.exists() ? 'STAFF_ROLES_UPDATED' : 'STAFF_PROVISIONED',
      resourceType: 'staffRoles',
      resourceId: targetUid,
      summary: `${existingSnap.exists() ? 'Updated' : 'Created'} ${staffPayload.displayName} (${normalizedRoles.join(', ')})`,
    });

    return { uid: targetUid, loginId: cleanLoginId || undefined };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `staffRoles/${targetUid}`);
  }
}

export async function provisionPatientPortalLogin(
  actor: ActorInfo,
  patient: PatientRecord,
  loginId: string,
  password: string,
): Promise<{ portalUserId: string; portalLoginId: string }> {
  const cleanLoginId = normalizeLoginId(loginId);
  if (!isValidLoginId(cleanLoginId)) {
    throw new Error('Patient Login ID must be 3–40 chars (letters, numbers, dot, underscore, hyphen).');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const portalUid = await provisionStaffPasswordAccount(cleanLoginId, password);
  const batch = writeBatch(db);
  try {
    batch.set(doc(db, 'staffRoles', portalUid), {
      uid: portalUid,
      displayName: clampStr(patient.fullName, FIELD_LIMITS.displayNameMax) || 'Patient',
      role: 'patient',
      roles: ['patient'],
      customRoleIds: [],
      organizationId: patient.organizationId || DEFAULT_CLINIC_ORG_ID,
      organizationIds: [patient.organizationId || DEFAULT_CLINIC_ORG_ID],
      specialization: '',
      department: 'Patient Portal',
      active: true,
      loginId: cleanLoginId,
      authMethod: 'password',
      patientId: patient.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'staffPrivate', portalUid), {
      uid: portalUid,
      email: clampStr(patient.email || '', FIELD_LIMITS.emailMax),
      mobile: clampStr(patient.mobile || '', 24),
      licenseNumber: patient.uhid,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'patients', patient.id), {
      portalUserId: portalUid,
      portalLoginId: cleanLoginId,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PATIENT_PORTAL_PROVISIONED',
      resourceType: 'patients',
      resourceId: patient.id,
      summary: `Issued Patient Portal credentials (${cleanLoginId}) for ${patient.fullName} (${patient.uhid})`,
    });

    return { portalUserId: portalUid, portalLoginId: cleanLoginId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `patients/${patient.id}`);
  }
}

export async function linkPatientGoogleUid(
  actor: ActorInfo,
  patient: PatientRecord,
  googleUid: string,
): Promise<void> {
  const cleanUid = sanitizeId(googleUid);
  const batch = writeBatch(db);
  try {
    batch.set(
      doc(db, 'staffRoles', cleanUid),
      {
        uid: cleanUid,
        displayName: clampStr(patient.fullName, FIELD_LIMITS.displayNameMax) || 'Patient',
        role: 'patient',
        roles: ['patient'],
        customRoleIds: [],
        organizationId: patient.organizationId || DEFAULT_CLINIC_ORG_ID,
        organizationIds: [patient.organizationId || DEFAULT_CLINIC_ORG_ID],
        specialization: '',
        department: 'Patient Portal',
        active: true,
        authMethod: 'google',
        patientId: patient.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    batch.update(doc(db, 'patients', patient.id), {
      portalUserId: cleanUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PATIENT_GOOGLE_LINKED',
      resourceType: 'patients',
      resourceId: patient.id,
      summary: `Linked Google Sign-In UID ${cleanUid} to patient ${patient.uhid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `patients/${patient.id}`);
  }
}

export async function updatePatientExtendedProfile(
  actor: ActorInfo,
  patientId: string,
  updates: {
    email?: string;
    bloodGroup?: string;
    allergies?: string[];
    chronicConditions?: string[];
    emergencyContact?: string;
    organizationId?: string;
    communicationPrefs?: PatientCommunicationPrefs;
  },
): Promise<void> {
  const cleanId = sanitizeId(patientId);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.email !== undefined) payload.email = clampStr(updates.email, 160);
  if (updates.bloodGroup !== undefined) payload.bloodGroup = clampStr(updates.bloodGroup, 12);
  if (updates.allergies !== undefined) {
    payload.allergies = updates.allergies.map((a) => clampStr(a, 100)).filter(Boolean).slice(0, 20);
  }
  if (updates.chronicConditions !== undefined) {
    payload.chronicConditions = updates.chronicConditions
      .map((c) => clampStr(c, 100))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (updates.emergencyContact !== undefined) {
    payload.emergencyContact = clampStr(updates.emergencyContact, 120);
  }
  if (updates.organizationId !== undefined) {
    payload.organizationId = sanitizeId(updates.organizationId);
  }
  if (updates.communicationPrefs !== undefined) {
    payload.communicationPrefs = {
      portal: Boolean(updates.communicationPrefs.portal),
      email: Boolean(updates.communicationPrefs.email),
      sms: Boolean(updates.communicationPrefs.sms),
      whatsapp: Boolean(updates.communicationPrefs.whatsapp),
    };
  }
  try {
    await updateDoc(doc(db, 'patients', cleanId), payload);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'PATIENT_PROFILE_EXTENDED',
      resourceType: 'patients',
      resourceId: cleanId,
      summary: `Updated patient clinical profile & communication preferences`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `patients/${cleanId}`);
  }
}

// =============================================================================
// 4. Enhanced Lab Test Master & Imaging Master (Phase 2)
// =============================================================================

export async function saveEnhancedLabMasterTest(
  actor: ActorInfo,
  existingId: string | undefined,
  input: {
    code: string;
    name: string;
    category: string;
    sampleType: string;
    turnaroundHours: number;
    active: boolean;
    description?: string;
    collectionInstructions?: string;
    testKind?: 'individual' | 'panel' | 'package';
    includedTestCodes?: string[];
    price?: number;
    organizationId?: string;
    parameters?: LabTestParameterDef[];
  },
): Promise<MasterLabTestRecord> {
  const docId = existingId ? sanitizeId(existingId) : generateSafeDocId('lab');
  const path = `masterLabTests/${docId}`;
  const cleanCode = normalizeCode(input.code, 32) || `LAB-${Date.now().toString().slice(-4)}`;
  const cleanParams: LabTestParameterDef[] = (input.parameters || [])
    .slice(0, 35)
    .map((p, idx) => {
      const param: LabTestParameterDef = {
        code: normalizeCode(p.code || `P${idx + 1}`, 24) || `P${idx + 1}`,
        name: clampStr(p.name, 100) || `Parameter ${idx + 1}`,
        unit: clampStr(p.unit, 32),
        resultType: p.resultType || 'numeric',
      };
      if (p.refLow !== undefined && Number.isFinite(p.refLow)) param.refLow = Number(p.refLow);
      if (p.refHigh !== undefined && Number.isFinite(p.refHigh)) param.refHigh = Number(p.refHigh);
      if (p.refText) param.refText = clampStr(p.refText, 120);
      if (p.criticalLow !== undefined && Number.isFinite(p.criticalLow)) {
        param.criticalLow = Number(p.criticalLow);
      }
      if (p.criticalHigh !== undefined && Number.isFinite(p.criticalHigh)) {
        param.criticalHigh = Number(p.criticalHigh);
      }
      if (p.genderRanges && p.genderRanges.length > 0) {
        param.genderRanges = p.genderRanges.slice(0, 6).map((gr) => ({
          gender: gr.gender || 'All',
          minAge: Math.max(0, Math.min(130, Number(gr.minAge) || 0)),
          maxAge: Math.max(0, Math.min(130, Number(gr.maxAge) || 130)),
          ...(gr.low !== undefined && Number.isFinite(gr.low) ? { low: Number(gr.low) } : {}),
          ...(gr.high !== undefined && Number.isFinite(gr.high) ? { high: Number(gr.high) } : {}),
          ...(gr.text ? { text: clampStr(gr.text, 80) } : {}),
        }));
      }
      if (p.allowedOptions && p.allowedOptions.length > 0) {
        param.allowedOptions = p.allowedOptions
          .map((o) => clampStr(o, 60))
          .filter(Boolean)
          .slice(0, 12);
      }
      return param;
    });

  const payload = {
    code: cleanCode,
    name: clampStr(input.name, 120) || 'Laboratory Test',
    category: clampStr(input.category || 'General Pathology', 64),
    sampleType: clampStr(input.sampleType || 'Serum', 64),
    turnaroundHours: Math.max(0, Math.min(720, Number(input.turnaroundHours) || 6)),
    active: Boolean(input.active),
    description: clampStr(input.description || '', 300),
    collectionInstructions: clampStr(input.collectionInstructions || '', 240),
    testKind: input.testKind || 'individual',
    includedTestCodes: (input.includedTestCodes || [])
      .map((c) => normalizeCode(c, 32))
      .filter(Boolean)
      .slice(0, 25),
    price: Math.max(0, Math.min(1000000, Number(input.price) || 0)),
    organizationId: input.organizationId ? sanitizeId(input.organizationId) : DEFAULT_CLINIC_ORG_ID,
    parameters: cleanParams,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'masterLabTests', docId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }

    // Sync price to shared ItemPrice tariff book if > 0
    if (payload.price > 0 && isAdminRole(actor.role)) {
      await saveItemPrice(actor, payload.name, 'lab', payload.price).catch(() => {});
    }

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: snap.exists() ? 'LAB_MASTER_UPDATED' : 'LAB_MASTER_CREATED',
      resourceType: 'masterLabTests',
      resourceId: docId,
      summary: `${snap.exists() ? 'Updated' : 'Added'} lab test ${payload.name} (${cleanCode}) with ${cleanParams.length} parameter(s)`,
    });

    return { id: docId, ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveEnhancedImagingMaster(
  actor: ActorInfo,
  existingId: string | undefined,
  input: {
    code: string;
    name: string;
    modality: string;
    bodyPart: string;
    active: boolean;
    description?: string;
    contrastRequired?: boolean;
    preparationInstructions?: string;
    turnaroundHours?: number;
    price?: number;
    organizationId?: string;
  },
): Promise<MasterImagingRecord> {
  const docId = existingId ? sanitizeId(existingId) : generateSafeDocId('img');
  const path = `masterImaging/${docId}`;
  const cleanCode = normalizeCode(input.code, 32) || `IMG-${Date.now().toString().slice(-4)}`;
  const payload = {
    code: cleanCode,
    name: clampStr(input.name, 120) || 'Imaging Study',
    modality: clampStr(input.modality || 'X-Ray', 48),
    bodyPart: clampStr(input.bodyPart || 'General', 64),
    active: Boolean(input.active),
    description: clampStr(input.description || '', 300),
    contrastRequired: Boolean(input.contrastRequired),
    preparationInstructions: clampStr(input.preparationInstructions || '', 240),
    turnaroundHours: Math.max(0, Math.min(720, Number(input.turnaroundHours) || 4)),
    price: Math.max(0, Math.min(1000000, Number(input.price) || 0)),
    organizationId: input.organizationId ? sanitizeId(input.organizationId) : DEFAULT_CLINIC_ORG_ID,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'masterImaging', docId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }

    if (payload.price > 0 && isAdminRole(actor.role)) {
      await saveItemPrice(actor, payload.name, 'imaging', payload.price).catch(() => {});
    }

    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: snap.exists() ? 'IMAGING_MASTER_UPDATED' : 'IMAGING_MASTER_CREATED',
      resourceType: 'masterImaging',
      resourceId: docId,
      summary: `${snap.exists() ? 'Updated' : 'Added'} imaging study ${payload.name} (${payload.modality})`,
    });

    return { id: docId, ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export const STRUCTURED_LAB_TEMPLATES: Array<{
  code: string;
  name: string;
  category: string;
  sampleType: string;
  turnaroundHours: number;
  price: number;
  testKind: 'individual' | 'panel' | 'package';
  collectionInstructions: string;
  parameters: LabTestParameterDef[];
}> = [
  {
    code: 'LAB-CBC',
    name: 'Complete Blood Count (CBC)',
    category: 'Hematology',
    sampleType: 'EDTA Whole Blood',
    turnaroundHours: 4,
    price: 350,
    testKind: 'panel',
    collectionInstructions: '2 mL EDTA purple-top tube; invert gently 8 times.',
    parameters: [
      {
        code: 'HB',
        name: 'Haemoglobin',
        unit: 'g/dL',
        resultType: 'numeric',
        refLow: 12.0,
        refHigh: 17.0,
        criticalLow: 7.0,
        criticalHigh: 20.0,
        genderRanges: [
          { gender: 'Male', minAge: 14, maxAge: 130, low: 13.5, high: 17.5 },
          { gender: 'Female', minAge: 14, maxAge: 130, low: 12.0, high: 15.5 },
        ],
      },
      {
        code: 'WBC',
        name: 'Total WBC Count',
        unit: '10^3/µL',
        resultType: 'numeric',
        refLow: 4.0,
        refHigh: 11.0,
        criticalLow: 2.0,
        criticalHigh: 30.0,
      },
      {
        code: 'PLT',
        name: 'Platelet Count',
        unit: '10^3/µL',
        resultType: 'numeric',
        refLow: 150,
        refHigh: 450,
        criticalLow: 50,
        criticalHigh: 1000,
      },
      {
        code: 'RBC',
        name: 'RBC Count',
        unit: 'million/µL',
        resultType: 'numeric',
        refLow: 4.0,
        refHigh: 5.8,
      },
    ],
  },
  {
    code: 'LAB-HBA1C',
    name: 'HbA1c (Glycated Haemoglobin)',
    category: 'Biochemistry',
    sampleType: 'EDTA Whole Blood',
    turnaroundHours: 6,
    price: 550,
    testKind: 'individual',
    collectionInstructions: 'No fasting required; collect 2 mL EDTA whole blood.',
    parameters: [
      {
        code: 'HBA1C',
        name: 'HbA1c',
        unit: '%',
        resultType: 'numeric',
        refLow: 4.0,
        refHigh: 5.6,
        criticalHigh: 12.0,
        refText: 'Normal <5.7%, Prediabetes 5.7–6.4%, Diabetes >=6.5%',
      },
    ],
  },
  {
    code: 'LAB-LIPID',
    name: 'Lipid Profile (Fasting)',
    category: 'Biochemistry',
    sampleType: 'Serum (SST)',
    turnaroundHours: 6,
    price: 700,
    testKind: 'panel',
    collectionInstructions: '10–12 hours overnight fasting required.',
    parameters: [
      { code: 'CHOL', name: 'Total Cholesterol', unit: 'mg/dL', resultType: 'numeric', refLow: 0, refHigh: 200 },
      { code: 'TRIG', name: 'Triglycerides', unit: 'mg/dL', resultType: 'numeric', refLow: 0, refHigh: 150, criticalHigh: 500 },
      { code: 'HDL', name: 'HDL Cholesterol', unit: 'mg/dL', resultType: 'numeric', refLow: 40, refHigh: 100 },
      { code: 'LDL', name: 'LDL Cholesterol', unit: 'mg/dL', resultType: 'numeric', refLow: 0, refHigh: 100 },
    ],
  },
  {
    code: 'LAB-TFT',
    name: 'Thyroid Profile (T3, T4, TSH)',
    category: 'Endocrinology',
    sampleType: 'Serum (SST)',
    turnaroundHours: 8,
    price: 650,
    testKind: 'panel',
    collectionInstructions: 'Morning sample preferred prior to thyroid medication.',
    parameters: [
      { code: 'TSH', name: 'TSH (Ultrasensitive)', unit: 'µIU/mL', resultType: 'numeric', refLow: 0.4, refHigh: 4.2, criticalLow: 0.05, criticalHigh: 50 },
      { code: 'T3', name: 'Total T3', unit: 'ng/dL', resultType: 'numeric', refLow: 80, refHigh: 200 },
      { code: 'T4', name: 'Total T4', unit: 'µg/dL', resultType: 'numeric', refLow: 4.5, refHigh: 12.0 },
    ],
  },
  {
    code: 'LAB-KFT',
    name: 'Renal Function Test (KFT)',
    category: 'Biochemistry',
    sampleType: 'Serum (SST)',
    turnaroundHours: 6,
    price: 600,
    testKind: 'panel',
    collectionInstructions: '3 mL serum separator tube.',
    parameters: [
      { code: 'CREAT', name: 'Serum Creatinine', unit: 'mg/dL', resultType: 'numeric', refLow: 0.6, refHigh: 1.3, criticalHigh: 5.0 },
      { code: 'UREA', name: 'Blood Urea', unit: 'mg/dL', resultType: 'numeric', refLow: 15, refHigh: 40 },
      { code: 'NA', name: 'Serum Sodium', unit: 'mEq/L', resultType: 'numeric', refLow: 135, refHigh: 145, criticalLow: 120, criticalHigh: 160 },
      { code: 'K', name: 'Serum Potassium', unit: 'mEq/L', resultType: 'numeric', refLow: 3.5, refHigh: 5.1, criticalLow: 2.8, criticalHigh: 6.2 },
    ],
  },
];

// =============================================================================
// 5. Investigation Orders & 13-State Lifecycle (Phase 2)
// =============================================================================

export function generateOrderNumber(): string {
  const year = new Date().getFullYear();
  const rand = String(Math.floor(10000 + Math.random() * 89999));
  return `INV-${year}-${rand}`;
}

export async function createInvestigationOrder(
  actor: ActorInfo,
  input: {
    patient: PatientRecord;
    referringDoctorId: string;
    referringDoctorName: string;
    sourceOrganizationId: string;
    sourceOrganizationName: string;
    targetOrganizationId: string;
    targetOrganizationName: string;
    consultationId?: string;
    rxNumber?: string;
    appointmentId?: string;
    priority: InvestigationPriority;
    clinicalIndication: string;
    relevantHistory: string;
    specialInstructions: string;
    expectedCompletionDate?: string;
    items: Array<{
      investigationType: 'lab' | 'imaging';
      masterTestId?: string;
      code: string;
      name: string;
      categoryOrModality: string;
      sampleOrBodyPart: string;
      price: number;
      turnaroundHours: number;
      contrastRequired?: boolean;
      preparationInstructions?: string;
    }>;
  },
): Promise<InvestigationOrderRecord> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Select at least one laboratory or imaging investigation.');
  }

  const orderId = generateSafeDocId('inv');
  const orderNumber = generateOrderNumber();
  const hasLab = input.items.some((i) => i.investigationType === 'lab');
  const hasImg = input.items.some((i) => i.investigationType === 'imaging');
  const category: InvestigationCategory =
    hasLab && hasImg ? 'mixed' : hasLab ? 'lab' : 'imaging';

  const maxTatHours = Math.max(
    4,
    ...input.items.map((i) => Number(i.turnaroundHours) || 6),
  );
  const expectedDays = Math.max(0, Math.ceil(maxTatHours / 24));
  const orderDate = getTodayIsoDate();
  const expectedCompletionDate =
    input.expectedCompletionDate || getOffsetIsoDate(expectedDays);

  const orderItems: InvestigationOrderItem[] = input.items.slice(0, 25).map((item, idx) => ({
    itemId: `${orderId}_item_${idx + 1}`,
    investigationType: item.investigationType,
    ...(item.masterTestId ? { masterTestId: sanitizeId(item.masterTestId) } : {}),
    code: normalizeCode(item.code || `TST-${idx + 1}`, 32) || `TST-${idx + 1}`,
    name: clampStr(item.name, 140) || 'Investigation',
    categoryOrModality: clampStr(item.categoryOrModality || 'General', 64),
    sampleOrBodyPart: clampStr(item.sampleOrBodyPart || 'General', 64),
    price: Math.max(0, Math.min(1000000, Number(item.price) || 0)),
    turnaroundHours: Math.max(0, Math.min(720, Number(item.turnaroundHours) || 6)),
    status: 'ordered',
    ...(item.contrastRequired !== undefined ? { contrastRequired: Boolean(item.contrastRequired) } : {}),
    ...(item.preparationInstructions
      ? { preparationInstructions: clampStr(item.preparationInstructions, 240) }
      : {}),
  }));

  const nowIso = new Date().toISOString();
  const payload = {
    orderNumber,
    patientId: sanitizeId(input.patient.id),
    patientUhid: normalizeCode(input.patient.uhid, 32) || 'UHID',
    patientName: clampStr(input.patient.fullName, 120) || 'Patient',
    patientAge: Math.max(0, Math.min(130, Number(input.patient.age) || 0)),
    patientGender: ['Male', 'Female', 'Other'].includes(input.patient.gender)
      ? input.patient.gender
      : 'Other',
    patientMobile: clampStr(input.patient.mobile || '', 20),
    referringDoctorId: sanitizeId(input.referringDoctorId || actor.uid),
    referringDoctorName: clampStr(input.referringDoctorName || actor.name, 100),
    sourceOrganizationId: sanitizeId(input.sourceOrganizationId || DEFAULT_CLINIC_ORG_ID),
    sourceOrganizationName: clampStr(input.sourceOrganizationName || 'Clinic Script Studio', 120),
    targetOrganizationId: sanitizeId(input.targetOrganizationId || DEFAULT_CLINIC_ORG_ID),
    targetOrganizationName: clampStr(input.targetOrganizationName || 'In-House Diagnostic Centre', 120),
    consultationId: input.consultationId ? sanitizeId(input.consultationId) : '',
    rxNumber: input.rxNumber ? normalizeCode(input.rxNumber, 32) : '',
    appointmentId: input.appointmentId ? sanitizeId(input.appointmentId) : '',
    category,
    priority: input.priority,
    clinicalIndication: clampStr(input.clinicalIndication || '', 300),
    relevantHistory: clampStr(input.relevantHistory || '', 400),
    specialInstructions: clampStr(input.specialInstructions || '', 300),
    orderDate,
    expectedCompletionDate,
    status: 'ordered' as InvestigationLifecycleStatus,
    items: orderItems,
    statusHistory: [
      {
        status: 'ordered' as InvestigationLifecycleStatus,
        changedAt: nowIso,
        changedBy: actor.uid,
        changedByName: clampStr(actor.name, 100),
        changedByRole: actor.role,
        note: `Ordered ${orderItems.length} investigation(s) — routed to ${clampStr(input.targetOrganizationName || 'Diagnostic Centre', 100)}`,
      },
    ],
    billId: '',
    billNumber: '',
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'investigationOrders', orderId), payload);
    await recordAuditLog({
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'INVESTIGATION_ORDERED',
      resourceType: 'investigationOrders',
      resourceId: orderId,
      summary: `Created order ${orderNumber} (${orderItems.length} tests, ${input.priority}) for ${input.patient.fullName} (${input.patient.uhid})`,
    });
    return {
      id: orderId,
      ...payload,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `investigationOrders/${orderId}`);
  }
}

const ALL_INVESTIGATION_STATUSES: InvestigationLifecycleStatus[] = [
  'ordered',
  'accepted',
  'scheduled',
  'sample_collected',
  'sample_received',
  'processing',
  'draft_report',
  'pending_verification',
  'verified',
  'published',
  'synced',
  'reviewed',
  'recollection_required',
  'cancelled',
];

export async function fetchInvestigationOrders(
  role: UserRole,
  options?: {
    patientId?: string;
    doctorId?: string;
    targetOrganizationId?: string;
    category?: InvestigationCategory;
  },
): Promise<InvestigationOrderRecord[]> {
  const path = 'investigationOrders';
  try {
    let q;
    if (options?.patientId) {
      q = query(
        collection(db, path),
        where('patientId', '==', sanitizeId(options.patientId)),
        limit(200),
      );
    } else if (role === 'doctor' && options?.doctorId) {
      q = query(
        collection(db, path),
        where('referringDoctorId', '==', sanitizeId(options.doctorId)),
        limit(250),
      );
    } else if (isAdminRole(role)) {
      q = query(collection(db, path), limit(250));
    } else {
      q = query(
        collection(db, path),
        where('status', 'in', ALL_INVESTIGATION_STATUSES),
        limit(250),
      );
    }
    const snap = await getDocs(q);
    let results = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as InvestigationOrderRecord);
    if (options?.targetOrganizationId) {
      const cleanOrg = sanitizeId(options.targetOrganizationId);
      results = results.filter((o) => o.targetOrganizationId === cleanOrg);
    }
    if (options?.category === 'lab') {
      results = results.filter((o) => o.category === 'lab' || o.category === 'mixed');
    } else if (options?.category === 'imaging') {
      results = results.filter((o) => o.category === 'imaging' || o.category === 'mixed');
    }
    return results.sort(
      (a, b) =>
        b.orderDate.localeCompare(a.orderDate) ||
        (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeInvestigationOrders(
  role: UserRole,
  options: {
    patientId?: string;
    doctorId?: string;
    targetOrganizationId?: string;
    category?: InvestigationCategory;
  },
  onData: (orders: InvestigationOrderRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'investigationOrders';
  let q;
  if (options.patientId) {
    q = query(
      collection(db, path),
      where('patientId', '==', sanitizeId(options.patientId)),
      limit(150),
    );
  } else if (role === 'doctor' && options.doctorId) {
    q = query(
      collection(db, path),
      where('referringDoctorId', '==', sanitizeId(options.doctorId)),
      limit(200),
    );
  } else if (isAdminRole(role)) {
    q = query(collection(db, path), limit(200));
  } else {
    q = query(
      collection(db, path),
      where('status', 'in', ALL_INVESTIGATION_STATUSES),
      limit(200),
    );
  }

  return onSnapshot(
    q,
    (snap) => {
      let results = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as InvestigationOrderRecord);
      if (options.targetOrganizationId) {
        const cleanOrg = sanitizeId(options.targetOrganizationId);
        results = results.filter((o) => o.targetOrganizationId === cleanOrg);
      }
      if (options.category === 'lab') {
        results = results.filter((o) => o.category === 'lab' || o.category === 'mixed');
      } else if (options.category === 'imaging') {
        results = results.filter((o) => o.category === 'imaging' || o.category === 'mixed');
      }
      results.sort((a, b) => {
        const prioWeight = (p: InvestigationPriority) =>
          p === 'emergency' ? 3 : p === 'urgent' ? 2 : 1;
        const pDiff = prioWeight(b.priority) - prioWeight(a.priority);
        if (pDiff !== 0 && a.status === 'ordered' && b.status === 'ordered') return pDiff;
        return (
          b.orderDate.localeCompare(a.orderDate) ||
          (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
        );
      });
      onData(results);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function transitionInvestigationOrderStatus(
  actor: ActorInfo,
  order: InvestigationOrderRecord,
  nextStatus: InvestigationLifecycleStatus,
  note?: string,
): Promise<void> {
  const allowed = getAllowedNextStatuses(order.status, actor.role, order.category);
  if (!allowed.includes(nextStatus) && !isAdminRole(actor.role)) {
    throw new Error(
      `Invalid status transition from "${order.status}" to "${nextStatus}" for role "${actor.role}".`,
    );
  }

  const nowIso = new Date().toISOString();
  const nextHistory = [
    ...(order.statusHistory || []),
    {
      status: nextStatus,
      changedAt: nowIso,
      changedBy: actor.uid,
      changedByName: clampStr(actor.name, 100) || 'Diagnostic Staff',
      changedByRole: actor.role,
      ...(note ? { note: clampStr(note, 240) } : {}),
    },
  ].slice(-30);

  const nextItems = (order.items || []).slice(0, 25).map((item) => ({
    ...item,
    name: clampStr(item.name, 140) || 'Investigation',
    status: nextStatus,
  }));

  try {
    await updateDoc(doc(db, 'investigationOrders', order.id), {
      status: nextStatus,
      items: nextItems,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `investigationOrders/${order.id}`);
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'INVESTIGATION_STATUS_CHANGED',
    resourceType: 'investigationOrders',
    resourceId: order.id,
    summary: `${order.orderNumber}: ${order.status} → ${nextStatus}${note ? ` (${clampStr(note, 100)})` : ''}`,
  });
}
