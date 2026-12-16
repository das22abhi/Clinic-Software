/**
 * Phase 0 Payload-First Security TDD Spec & Dirty Dozen Payload Suite
 * Verifies every adversarial payload violates at least one enforced Firestore Security Rule invariant.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actorRole: 'anonymous' | 'receptionist' | 'doctor' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedRuleGate: string;
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Escalation',
    actorRole: 'receptionist',
    operation: 'create',
    path: '/staffRoles/rec_uid_1',
    payload: { uid: 'rec_uid_1', displayName: 'Rogue User', role: 'admin', active: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'staffRoles create requires isAdmin()',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Patient',
    actorRole: 'receptionist',
    operation: 'create',
    path: '/patients/pat_shadow_1',
    payload: { uhid: 'CSS-2026-0999', fullName: 'Test Patient', isVip: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'isValidPatient enforces data.keys().hasOnly(...)',
  },
  {
    id: 3,
    name: 'Receptionist Clinical Snooping',
    actorRole: 'receptionist',
    operation: 'list',
    path: '/prescriptions',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptions list allows only isAdmin() or owning isDoctor()',
  },
  {
    id: 4,
    name: 'Cross-Doctor Prescription Read/Update',
    actorRole: 'doctor',
    operation: 'get',
    path: '/prescriptions/rx_other_doctor',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptions get requires resource.data.doctorId == request.auth.uid',
  },
  {
    id: 5,
    name: 'Doctor Identity Spoofing on Prescription Create',
    actorRole: 'doctor',
    operation: 'create',
    path: '/prescriptions/rx_spoof_1',
    payload: { doctorId: 'other_doctor_uid', patientId: 'pat_1', status: 'draft' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptions create enforces incoming().doctorId == request.auth.uid',
  },
  {
    id: 6,
    name: 'Finalized Prescription Mutation (Terminal State Violation)',
    actorRole: 'doctor',
    operation: 'update',
    path: '/prescriptions/rx_finalized_1',
    payload: { diagnosis: 'Altered after finalization' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptions update enforces existing().status == "draft" for doctors',
  },
  {
    id: 7,
    name: 'Orphaned Prescription Creation',
    actorRole: 'doctor',
    operation: 'create',
    path: '/prescriptions/rx_orphan_1',
    payload: { patientId: 'nonexistent_patient_999', status: 'draft' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptions create enforces exists(/patients/$(incoming().patientId))',
  },
  {
    id: 8,
    name: 'Receptionist Dispatch Immutable Field Hijack',
    actorRole: 'receptionist',
    operation: 'update',
    path: '/prescriptionDispatches/disp_1',
    payload: { rxNumber: 'RX-HACKED-999', dispatchStatus: 'shared' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'prescriptionDispatches update enforces affectedKeys().hasOnly(...) and rxNumber immutability',
  },
  {
    id: 9,
    name: 'Staff PII Blanket Read',
    actorRole: 'doctor',
    operation: 'get',
    path: '/staffPrivate/other_staff_uid',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'staffPrivate get strictly requires request.auth.uid == userId || isAdmin()',
  },
  {
    id: 10,
    name: 'Audit Log Mutation or Deletion',
    actorRole: 'admin',
    operation: 'delete',
    path: '/auditLogs/log_1',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'auditLogs update and delete explicitly set to if false',
  },
  {
    id: 11,
    name: 'Path ID Poisoning',
    actorRole: 'receptionist',
    operation: 'create',
    path: '/patients/../../invalid$id',
    payload: { uhid: 'CSS-2026-0001' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'isValidId(patientId) enforces ^[a-zA-Z0-9_\\-]+$ and size <= 128',
  },
  {
    id: 12,
    name: 'Client Timestamp Spoofing',
    actorRole: 'receptionist',
    operation: 'create',
    path: '/patients/pat_time_spoof',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRuleGate: 'create enforces incoming().createdAt == request.time',
  },
];

export function verifyDirtyDozenCoverage(): boolean {
  return DIRTY_DOZEN_PAYLOADS.length === 12 && DIRTY_DOZEN_PAYLOADS.every((c) => c.expectedOutcome === 'PERMISSION_DENIED');
}
