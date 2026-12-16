# Clinic Script Studio — Security Specification (Phase 0 TDD)

## 1. Data Invariants & Relationship Mapping

1. **Master Role Authority**: `staffRoles/{uid}` and `admins/{uid}` are the single source of truth for RBAC. Only verified Administrators can assign or modify roles. Self-assigned roles are forbidden.
2. **PII Isolation**: Staff PII (`email`, `mobile`, `licenseNumber`) is isolated in `staffPrivate/{uid}` and restricted exclusively to the document owner or verified Administrators.
3. **Clinical Data Isolation**: Clinical prescriptions (`prescriptions/{prescriptionId}`) containing diagnosis, complaints, notes, medications, and investigations are strictly restricted to Administrators and the owning Doctor (`resource.data.doctorId == request.auth.uid`). Receptionists have ZERO read or write access to `prescriptions`.
4. **Operational Dispatch Separation**: `prescriptionDispatches/{dispatchId}` holds strictly operational sharing metadata (`dispatchStatus`, `channel`, `sharedCount`, `sharedBy`, `sharedDate`) without any clinical details. Receptionists may read dispatches and update ONLY sharing status fields.
5. **Relational Integrity**: Every `prescriptions` creation must reference an existing `patients/{patientId}` document. Every `prescriptionDispatches` creation must reference an existing `prescriptions/{prescriptionId}` (or atomically created in the same batch via `existsAfter`).
6. **Terminal State Locking**: Once a prescription reaches `status == 'finalized'`, doctors cannot alter its clinical fields; only an Administrator override may amend it.
7. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on creation and remain immutable on updates. `updatedAt` must equal `request.time` on every write. `auditLogs` are append-only (no updates or deletes).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Self-Assigned Admin Escalation**: Non-admin user writes `{ uid: selfUid, role: "admin", active: true }` to `/staffRoles/{selfUid}`.
2. **Shadow Field Injection on Patient**: Authorized receptionist creates `/patients/pat_1` with an extra undeclared ghost field `{ ..., isVip: true }`.
3. **Receptionist Clinical Snooping**: Active receptionist executes `get` or `list` on `/prescriptions/{rxId}`.
4. **Cross-Doctor Prescription Tampering**: Doctor A attempts `get`, `list`, or `update` on Doctor B's `/prescriptions/{rxId}` where `doctorId != auth.uid`.
5. **Doctor Spoofing on Prescription Create**: Doctor A attempts to create a prescription with `doctorId: "doctor_b_uid"`.
6. **Finalized Prescription Mutation**: Doctor A attempts to edit `diagnosis` on a prescription whose existing `status == "finalized"`.
7. **Orphaned Prescription Creation**: Doctor creates `/prescriptions/rx_orphan` pointing to non-existent `patientId: "nonexistent_pat"`.
8. **Receptionist Dispatch Field Hijack**: Receptionist attempts to update `rxNumber` or `doctorId` on `/prescriptionDispatches/{id}` outside the allowed dispatch fields.
9. **Staff PII Blanket Read**: Doctor A attempts `get` on `/staffPrivate/{doctorBUid}`.
10. **Audit Log Forgery / Tampering**: Doctor attempts to `update` or `delete` an existing `/auditLogs/{logId}` or create one with `actorId != auth.uid`.
11. **Path ID Poisoning**: User attempts to write `/patients/` with a 200-char ID containing invalid characters (`../../etc/passwd`).
12. **Client Timestamp Spoofing**: User creates `/patients/pat_fake_time` with client-forged `createdAt` not matching `request.time`.
