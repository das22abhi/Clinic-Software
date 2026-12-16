import {
  collection,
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
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateSafeDocId, getEffectiveBillBalance, recordAuditLog } from './clinicService';
import { STRUCTURED_LAB_TEMPLATES } from './platformService';
import { DEFAULT_CLINIC_ORG_ID, getAllowedNextStatuses, isAdminRole } from './rbac';
import type {
  BillRecord,
  GenderOption,
  InvestigationLifecycleStatus,
  InvestigationOrderRecord,
  LabReportRecord,
  LabReportStatus,
  LabResultFlag,
  LabResultRow,
  LabSampleHistoryEntry,
  LabSampleRecord,
  LabSampleStatus,
  LabTestParameterDef,
  MasterLabTestRecord,
  UserRole,
} from '../types/clinic';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

function normalizeCode(raw: string, maxLen: number): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, maxLen);
}

export interface LabActorInfo {
  uid: string;
  name: string;
  role: UserRole;
  qualification?: string;
  registrationNumber?: string;
  organizationId?: string;
}

export function generateSampleCode(): string {
  const year = new Date().getFullYear();
  const rand = String(Math.floor(10000 + Math.random() * 89999));
  return `SMP-${year}-${rand}`;
}

export function generateLabReportNumber(): string {
  const year = new Date().getFullYear();
  const rand = String(Math.floor(10000 + Math.random() * 89999));
  return `LABRPT-${year}-${rand}`;
}

async function updateOrderStatusInLab(
  actor: LabActorInfo,
  order: InvestigationOrderRecord,
  nextStatus: InvestigationLifecycleStatus,
  note?: string,
): Promise<void> {
  const allowed = getAllowedNextStatuses(order.status, actor.role, order.category);
  const canForcePublish =
    nextStatus === 'published' && (isAdminRole(actor.role) || actor.role === 'pathologist');
  if (!allowed.includes(nextStatus) && !isAdminRole(actor.role) && !canForcePublish) {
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
      changedByName: clampStr(actor.name, 100) || 'Lab Staff',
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
}

function buildSampleTransitionUpdate(
  actor: LabActorInfo,
  sample: LabSampleRecord,
  nextStatus: LabSampleStatus,
  noteOrReason?: string,
): { updates: Record<string, unknown>; cleanNote: string } {
  const nowIso = new Date().toISOString();
  const cleanNote = clampStr(noteOrReason || '', 240);
  const nextHistory: LabSampleHistoryEntry[] = [
    ...(sample.history || []),
    {
      status: nextStatus,
      changedAt: nowIso,
      changedBy: actor.uid,
      changedByName: clampStr(actor.name, 100),
      ...(cleanNote ? { note: cleanNote } : {}),
    },
  ].slice(-25);

  const updates: Record<string, unknown> = {
    status: nextStatus,
    history: nextHistory,
    updatedAt: serverTimestamp(),
  };

  if (nextStatus === 'received') {
    updates.receivedAt = nowIso;
    updates.receivedById = actor.uid;
    updates.receivedByName = clampStr(actor.name, 100);
  } else if (nextStatus === 'accepted') {
    updates.acceptedAt = nowIso;
    updates.acceptedByName = clampStr(actor.name, 100);
    if (!sample.receivedAt) {
      updates.receivedAt = nowIso;
      updates.receivedById = actor.uid;
      updates.receivedByName = clampStr(actor.name, 100);
    }
  } else if (nextStatus === 'rejected' || nextStatus === 'recollection_requested') {
    if (!cleanNote) {
      throw new Error('Please specify a specimen rejection / recollection reason.');
    }
    updates.rejectionReason = cleanNote;
  }

  return { updates, cleanNote };
}

// =============================================================================
// 1. Clinically Validated Reference Range & Auto-Flagging Engine
// =============================================================================

export function resolveEffectiveReferenceRange(
  param: LabTestParameterDef,
  patientAge: number,
  patientGender: GenderOption,
): {
  refLow?: number;
  refHigh?: number;
  refText?: string;
  display: string;
} {
  let refLow = param.refLow;
  let refHigh = param.refHigh;
  let refText = param.refText;

  if (Array.isArray(param.genderRanges) && param.genderRanges.length > 0) {
    // Prefer exact gender match first, then 'All'
    const exactGender = param.genderRanges.find(
      (r) =>
        r.gender === patientGender &&
        patientAge >= (r.minAge ?? 0) &&
        patientAge <= (r.maxAge ?? 130),
    );
    const allGender = param.genderRanges.find(
      (r) =>
        r.gender === 'All' &&
        patientAge >= (r.minAge ?? 0) &&
        patientAge <= (r.maxAge ?? 130),
    );
    const chosen = exactGender || allGender;
    if (chosen) {
      if (chosen.low !== undefined) refLow = chosen.low;
      if (chosen.high !== undefined) refHigh = chosen.high;
      if (chosen.text) refText = chosen.text;
    }
  }

  let display = '';
  if (refText && refText.trim()) {
    display = refText.trim();
  } else if (refLow !== undefined && refHigh !== undefined) {
    display = `${refLow} – ${refHigh}${param.unit ? ` ${param.unit}` : ''}`;
  } else if (refLow !== undefined) {
    display = `>= ${refLow}${param.unit ? ` ${param.unit}` : ''}`;
  } else if (refHigh !== undefined) {
    display = `<= ${refHigh}${param.unit ? ` ${param.unit}` : ''}`;
  } else if (param.allowedOptions && param.allowedOptions.length > 0) {
    display = param.allowedOptions[0];
  } else {
    display = '—';
  }

  return { refLow, refHigh, refText, display };
}

export function evaluateLabResultFlag(
  observedValue: string,
  meta: Pick<
    LabResultRow,
    'resultType' | 'refLow' | 'refHigh' | 'criticalLow' | 'criticalHigh' | 'refRangeDisplay'
  >,
): LabResultFlag {
  const raw = (observedValue || '').trim();
  if (!raw) return 'normal';

  if (meta.resultType === 'numeric') {
    const num = Number(raw);
    if (!Number.isFinite(num)) return 'normal';
    if (meta.criticalLow !== undefined && num <= meta.criticalLow) return 'critical_low';
    if (meta.criticalHigh !== undefined && num >= meta.criticalHigh) return 'critical_high';
    if (meta.refLow !== undefined && num < meta.refLow) return 'low';
    if (meta.refHigh !== undefined && num > meta.refHigh) return 'high';
    return 'normal';
  }

  const lower = raw.toLowerCase();
  const refLower = (meta.refRangeDisplay || '').toLowerCase();
  const abnormalKeywords = [
    'positive',
    'reactive',
    'detected',
    'abnormal',
    'present',
    'high',
    'critical',
    'elevated',
    'turbid',
    'cloudy',
  ];
  const normalKeywords = ['negative', 'non-reactive', 'non reactive', 'not detected', 'normal', 'absent', 'clear'];

  if (abnormalKeywords.some((k) => lower === k || lower.includes(k)) && !normalKeywords.some((k) => lower.includes(k))) {
    return 'abnormal';
  }
  if (
    meta.resultType === 'categorical' &&
    refLower &&
    refLower !== '—' &&
    normalKeywords.some((k) => refLower.includes(k)) &&
    !normalKeywords.some((k) => lower.includes(k))
  ) {
    return 'abnormal';
  }
  return 'normal';
}

export const LAB_FLAG_META: Record<
  LabResultFlag,
  { label: string; shortLabel: string; className: string; isCritical: boolean; isAbnormal: boolean }
> = {
  normal: {
    label: 'Normal',
    shortLabel: 'NORMAL',
    className: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    isCritical: false,
    isAbnormal: false,
  },
  low: {
    label: 'Low',
    shortLabel: 'LOW',
    className: 'text-amber-800 bg-amber-50 border-amber-200',
    isCritical: false,
    isAbnormal: true,
  },
  high: {
    label: 'High',
    shortLabel: 'HIGH',
    className: 'text-amber-800 bg-amber-50 border-amber-200',
    isCritical: false,
    isAbnormal: true,
  },
  critical_low: {
    label: 'Critical Low',
    shortLabel: 'CRITICAL LOW',
    className: 'text-rose-800 bg-rose-100 border-rose-300 font-semibold',
    isCritical: true,
    isAbnormal: true,
  },
  critical_high: {
    label: 'Critical High',
    shortLabel: 'CRITICAL HIGH',
    className: 'text-rose-800 bg-rose-100 border-rose-300 font-semibold',
    isCritical: true,
    isAbnormal: true,
  },
  abnormal: {
    label: 'Abnormal',
    shortLabel: 'ABNORMAL',
    className: 'text-amber-800 bg-amber-50 border-amber-200',
    isCritical: false,
    isAbnormal: true,
  },
};

export function buildInitialResultRowsForOrder(
  order: InvestigationOrderRecord,
  masterLabTests: MasterLabTestRecord[],
  existingReport?: LabReportRecord | null,
): LabResultRow[] {
  if (existingReport && existingReport.results && existingReport.results.length > 0) {
    return existingReport.results.map((r) => ({ ...r }));
  }

  const labItems = order.items.filter((i) => i.investigationType === 'lab');
  const rows: LabResultRow[] = [];

  for (const item of labItems) {
    const matchedMaster =
      masterLabTests.find((t) => item.masterTestId && t.id === item.masterTestId) ||
      masterLabTests.find((t) => t.code.toUpperCase() === item.code.toUpperCase()) ||
      masterLabTests.find((t) => t.name.toLowerCase() === item.name.toLowerCase());

    const matchedTemplate = STRUCTURED_LAB_TEMPLATES.find(
      (tpl) =>
        tpl.code.toUpperCase() === item.code.toUpperCase() ||
        tpl.name.toLowerCase() === item.name.toLowerCase() ||
        item.name.toLowerCase().includes(tpl.code.replace('LAB-', '').toLowerCase()),
    );

    let params: LabTestParameterDef[] = [];
    if (matchedMaster?.parameters && matchedMaster.parameters.length > 0) {
      params = matchedMaster.parameters;
    } else if (matchedMaster?.includedTestCodes && matchedMaster.includedTestCodes.length > 0) {
      for (const incCode of matchedMaster.includedTestCodes) {
        const incTest = masterLabTests.find(
          (t) => t.code.toUpperCase() === incCode.toUpperCase(),
        );
        if (incTest?.parameters?.length) {
          params.push(...incTest.parameters);
        }
      }
    } else if (matchedTemplate?.parameters?.length) {
      params = matchedTemplate.parameters;
    }

    if (params.length === 0) {
      rows.push({
        rowId: `${item.code}_RES`,
        testCode: item.code,
        testName: item.name,
        parameterCode: item.code,
        parameterName: item.name,
        resultType: 'text',
        observedValue: '',
        unit: '',
        refRangeDisplay: 'Clinician correlation advised',
        flag: 'normal',
        remarks: '',
      });
      continue;
    }

    for (const p of params) {
      const range = resolveEffectiveReferenceRange(p, order.patientAge, order.patientGender);
      const row: LabResultRow = {
        rowId: `${item.code}_${p.code}_${rows.length + 1}`,
        testCode: item.code,
        testName: item.name,
        parameterCode: p.code,
        parameterName: p.name,
        resultType: p.resultType,
        observedValue: '',
        unit: p.unit || '',
        refRangeDisplay: range.display,
        flag: 'normal',
        remarks: '',
      };
      if (range.refLow !== undefined) row.refLow = range.refLow;
      if (range.refHigh !== undefined) row.refHigh = range.refHigh;
      if (p.criticalLow !== undefined) row.criticalLow = p.criticalLow;
      if (p.criticalHigh !== undefined) row.criticalHigh = p.criticalHigh;
      if (p.allowedOptions && p.allowedOptions.length > 0) {
        row.allowedOptions = p.allowedOptions;
      }
      rows.push(row);
    }
  }

  return rows;
}

// =============================================================================
// 2. Sample Management (Barcodes, QR, Collection, Acceptance/Rejection, Recollection)
// =============================================================================

export function subscribeLabSamples(
  role: UserRole,
  targetOrganizationId: string | undefined,
  onData: (samples: LabSampleRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'labSamples';
  const q = isAdminRole(role)
    ? query(collection(db, path), limit(200))
    : query(
        collection(db, path),
        where('status', 'in', [
          'pending_collection',
          'collected',
          'received',
          'accepted',
          'rejected',
          'recollection_requested',
          'in_testing',
          'completed',
        ]),
        limit(200),
      );

  return onSnapshot(
    q,
    (snap) => {
      const cleanOrg = targetOrganizationId ? sanitizeId(targetOrganizationId) : '';
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as LabSampleRecord)
        .filter((s) => (!cleanOrg || isAdminRole(role) ? true : s.organizationId === cleanOrg))
        .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function collectLabSample(
  actor: LabActorInfo,
  order: InvestigationOrderRecord,
  input: {
    sampleType: string;
    collectionInstructions: string;
    collectedAt?: string;
    note?: string;
    parentSampleId?: string;
  },
): Promise<LabSampleRecord> {
  const sampleId = generateSafeDocId('smp');
  const sampleCode = generateSampleCode();
  const collectedAt = input.collectedAt || new Date().toISOString();
  const labItems = order.items.filter((i) => i.investigationType === 'lab');
  const rawNames = (labItems.length > 0 ? labItems : order.items)
    .map((i) => clampStr(i.name, 140))
    .filter(Boolean)
    .slice(0, 25);
  const testNames = rawNames.length > 0 ? rawNames : ['Laboratory Investigation'];
  const cleanOrderNumber = normalizeCode(order.orderNumber, 32) || 'INV-0000';
  const cleanPatientUhid = normalizeCode(order.patientUhid, 32) || 'UHID';
  const cleanPatientName = clampStr(order.patientName, 120) || 'Patient';
  const cleanGender: GenderOption = ['Male', 'Female', 'Other'].includes(order.patientGender)
    ? order.patientGender
    : 'Other';

  const qrPayload = `SMP:${sampleCode}|ORD:${cleanOrderNumber}|UHID:${cleanPatientUhid}|PT:${cleanPatientName.slice(0, 40)}|TYPE:${clampStr(input.sampleType, 40) || 'Specimen'}`;

  const historyEntry: LabSampleHistoryEntry = {
    status: 'collected',
    changedAt: collectedAt,
    changedBy: actor.uid,
    changedByName: clampStr(actor.name, 100) || 'Lab Technician',
    note: clampStr(
      input.note || `Specimen collected (${input.sampleType}) by ${actor.name || 'Lab Technician'}`,
      200,
    ),
  };

  const payload = {
    sampleCode,
    barcodeValue: sampleCode,
    qrPayload,
    orderId: sanitizeId(order.id),
    orderNumber: cleanOrderNumber,
    patientId: sanitizeId(order.patientId),
    patientUhid: cleanPatientUhid,
    patientName: cleanPatientName,
    patientAge: Math.max(0, Math.min(130, Number(order.patientAge) || 0)),
    patientGender: cleanGender,
    organizationId: sanitizeId(order.targetOrganizationId || DEFAULT_CLINIC_ORG_ID),
    organizationName: clampStr(order.targetOrganizationName || 'Pathology Lab', 120),
    sampleType: clampStr(input.sampleType, 64) || 'Serum / Whole Blood',
    collectionInstructions: clampStr(input.collectionInstructions || '', 240),
    testNames,
    status: 'collected' as LabSampleStatus,
    collectedAt,
    collectedById: actor.uid,
    collectedByName: clampStr(actor.name, 100) || 'Lab Technician',
    receivedAt: '',
    receivedById: '',
    receivedByName: '',
    acceptedAt: '',
    acceptedByName: '',
    rejectionReason: '',
    parentSampleId: input.parentSampleId ? sanitizeId(input.parentSampleId) : '',
    history: [historyEntry],
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'labSamples', sampleId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `labSamples/${sampleId}`);
  }

  // Advance linked Investigation Order to sample_collected if in an earlier or recollection state
  if (
    ['ordered', 'accepted', 'scheduled', 'recollection_required'].includes(order.status)
  ) {
    await updateOrderStatusInLab(
      actor,
      order,
      'sample_collected',
      `Specimen ${sampleCode} (${payload.sampleType}) collected`,
    );
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: input.parentSampleId ? 'LAB_SAMPLE_RECOLLECTED' : 'LAB_SAMPLE_COLLECTED',
    resourceType: 'labSamples',
    resourceId: sampleId,
    summary: `Collected sample ${sampleCode} (${payload.sampleType}) for ${order.orderNumber} / ${order.patientUhid}`,
  });

  return {
    id: sampleId,
    ...payload,
    createdAt: null,
    updatedAt: null,
  };
}

export async function transitionLabSample(
  actor: LabActorInfo,
  sample: LabSampleRecord,
  linkedOrder: InvestigationOrderRecord | undefined,
  nextStatus: LabSampleStatus,
  noteOrReason?: string,
): Promise<void> {
  const { updates, cleanNote } = buildSampleTransitionUpdate(
    actor,
    sample,
    nextStatus,
    noteOrReason,
  );

  try {
    await updateDoc(doc(db, 'labSamples', sample.id), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `labSamples/${sample.id}`);
  }

  if (linkedOrder) {
    if (
      nextStatus === 'received' &&
      ['ordered', 'accepted', 'scheduled', 'sample_collected'].includes(linkedOrder.status)
    ) {
      await updateOrderStatusInLab(
        actor,
        linkedOrder,
        'sample_received',
        `Sample ${sample.sampleCode} received in laboratory`,
      );
    } else if (
      (nextStatus === 'accepted' || nextStatus === 'in_testing') &&
      ['sample_collected', 'sample_received', 'accepted'].includes(linkedOrder.status)
    ) {
      await updateOrderStatusInLab(
        actor,
        linkedOrder,
        'processing',
        `Sample ${sample.sampleCode} ${nextStatus === 'accepted' ? 'accepted' : 'testing started'}`,
      );
    } else if (
      (nextStatus === 'rejected' || nextStatus === 'recollection_requested') &&
      !['pending_verification', 'verified', 'published', 'synced', 'reviewed', 'cancelled'].includes(
        linkedOrder.status,
      )
    ) {
      await updateOrderStatusInLab(
        actor,
        linkedOrder,
        'recollection_required',
        `Sample ${sample.sampleCode} rejected: ${cleanNote}`,
      );
    }
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: `LAB_SAMPLE_${nextStatus.toUpperCase()}`,
    resourceType: 'labSamples',
    resourceId: sample.id,
    summary: `Sample ${sample.sampleCode} (${sample.orderNumber}) → ${nextStatus}${cleanNote ? `: ${cleanNote}` : ''}`,
  });
}

// =============================================================================
// 3. Laboratory Results & Pathologist Verification Workflow
// =============================================================================

export function subscribeLabReports(
  role: UserRole,
  options: {
    organizationId?: string;
    patientId?: string;
    publishedOnly?: boolean;
  },
  onData: (reports: LabReportRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'labReports';
  let q;
  if (options.patientId && options.publishedOnly) {
    q = query(
      collection(db, path),
      where('patientId', '==', sanitizeId(options.patientId)),
      where('status', '==', 'published'),
      limit(150),
    );
  } else if (options.patientId) {
    q = query(
      collection(db, path),
      where('patientId', '==', sanitizeId(options.patientId)),
      limit(150),
    );
  } else if (!isAdminRole(role)) {
    q = query(
      collection(db, path),
      where('status', 'in', [
        'draft',
        'pending_verification',
        'verified',
        'published',
        'rejected',
      ]),
      limit(200),
    );
  } else {
    q = query(collection(db, path), limit(200));
  }

  return onSnapshot(
    q,
    (snap) => {
      const cleanOrg = options.organizationId ? sanitizeId(options.organizationId) : '';
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as LabReportRecord)
        .filter((r) => (options.publishedOnly ? r.status === 'published' : true))
        .filter((r) => (!cleanOrg || isAdminRole(role) ? true : r.organizationId === cleanOrg))
        .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function fetchPublishedLabReportsForPatient(
  patientId: string,
): Promise<LabReportRecord[]> {
  const path = 'labReports';
  try {
    const q = query(
      collection(db, path),
      where('patientId', '==', sanitizeId(patientId)),
      where('status', '==', 'published'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as LabReportRecord)
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sanitizeLabResultRows(rows: LabResultRow[]): LabResultRow[] {
  const validResultTypes: LabResultRow['resultType'][] = [
    'numeric',
    'text',
    'qualitative',
    'categorical',
  ];
  const validFlags: LabResultFlag[] = [
    'normal',
    'low',
    'high',
    'critical_low',
    'critical_high',
    'abnormal',
  ];

  return rows.slice(0, 60).map((r, idx) => {
    const cleanRow: LabResultRow = {
      rowId: clampStr(r.rowId, 64) || `R_${idx + 1}`,
      testCode: clampStr(r.testCode, 32) || 'LAB',
      testName: clampStr(r.testName, 120) || 'Laboratory Test',
      parameterCode: clampStr(r.parameterCode, 32) || `P${idx + 1}`,
      parameterName: clampStr(r.parameterName, 120) || `Parameter ${idx + 1}`,
      resultType: validResultTypes.includes(r.resultType) ? r.resultType : 'numeric',
      observedValue: clampStr(r.observedValue || '', 120),
      unit: clampStr(r.unit || '', 32),
      refRangeDisplay: clampStr(r.refRangeDisplay, 140) || '—',
      flag: validFlags.includes(r.flag) ? r.flag : 'normal',
      remarks: clampStr(r.remarks || '', 200),
    };
    if (typeof r.refLow === 'number' && Number.isFinite(r.refLow)) cleanRow.refLow = Number(r.refLow);
    if (typeof r.refHigh === 'number' && Number.isFinite(r.refHigh)) cleanRow.refHigh = Number(r.refHigh);
    if (typeof r.criticalLow === 'number' && Number.isFinite(r.criticalLow)) {
      cleanRow.criticalLow = Number(r.criticalLow);
    }
    if (typeof r.criticalHigh === 'number' && Number.isFinite(r.criticalHigh)) {
      cleanRow.criticalHigh = Number(r.criticalHigh);
    }
    if (Array.isArray(r.allowedOptions) && r.allowedOptions.length > 0) {
      const cleanedOpts = r.allowedOptions
        .slice(0, 12)
        .map((o) => clampStr(String(o || ''), 60))
        .filter(Boolean);
      if (cleanedOpts.length > 0) {
        cleanRow.allowedOptions = cleanedOpts;
      }
    }
    return cleanRow;
  });
}

function assertValidLabReportCreatePayload(payload: {
  reportNumber: string;
  orderId: string;
  orderNumber: string;
  sampleCode: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientAge: number;
  referringDoctorId: string;
  organizationId: string;
  rxNumber: string;
  testNames: string[];
  results: LabResultRow[];
  createdBy: string;
}): void {
  const idRegex = /^[a-zA-Z0-9_-]{1,128}$/;
  const codeRegex = /^[A-Z0-9-]+$/;
  if (payload.reportNumber.length < 4 || payload.reportNumber.length > 32 || !codeRegex.test(payload.reportNumber)) {
    throw new Error(`Invalid report number format: "${payload.reportNumber}"`);
  }
  if (!idRegex.test(payload.orderId)) {
    throw new Error(`Invalid order ID format: "${payload.orderId}"`);
  }
  if (payload.orderNumber.length < 4 || payload.orderNumber.length > 32 || !codeRegex.test(payload.orderNumber)) {
    throw new Error(`Invalid order number format: "${payload.orderNumber}"`);
  }
  if (payload.sampleCode && (payload.sampleCode.length > 32 || !codeRegex.test(payload.sampleCode))) {
    throw new Error(`Invalid sample code format: "${payload.sampleCode}"`);
  }
  if (!idRegex.test(payload.patientId)) {
    throw new Error(`Invalid patient ID format: "${payload.patientId}"`);
  }
  if (payload.patientUhid.length < 1 || payload.patientUhid.length > 32 || !codeRegex.test(payload.patientUhid)) {
    throw new Error(`Invalid patient UHID format: "${payload.patientUhid}"`);
  }
  if (!payload.patientName || payload.patientName.length > 120) {
    throw new Error('Patient name is required for laboratory reporting.');
  }
  if (!Number.isFinite(payload.patientAge) || payload.patientAge < 0 || payload.patientAge > 130) {
    throw new Error('Patient age must be between 0 and 130.');
  }
  if (!idRegex.test(payload.referringDoctorId)) {
    throw new Error(`Invalid referring doctor ID: "${payload.referringDoctorId}"`);
  }
  if (!idRegex.test(payload.organizationId)) {
    throw new Error(`Invalid organization ID: "${payload.organizationId}"`);
  }
  if (payload.rxNumber && (payload.rxNumber.length > 32 || !codeRegex.test(payload.rxNumber))) {
    throw new Error(`Invalid Rx number format: "${payload.rxNumber}"`);
  }
  if (payload.testNames.length === 0 || payload.results.length === 0) {
    throw new Error('At least one test parameter is required.');
  }
  if (!idRegex.test(payload.createdBy)) {
    throw new Error('Invalid authenticated user ID.');
  }
}

export async function saveLabReportDraftOrSubmit(
  actor: LabActorInfo,
  order: InvestigationOrderRecord,
  sample: LabSampleRecord | undefined,
  existingReport: LabReportRecord | null | undefined,
  input: {
    results: LabResultRow[];
    technicianRemarks: string;
    submitForVerification: boolean;
  },
): Promise<LabReportRecord> {
  const cleanResults = sanitizeLabResultRows(input.results);
  if (cleanResults.length === 0) {
    throw new Error('Add at least one test parameter before saving results.');
  }
  if (input.submitForVerification && cleanResults.some((r) => !r.observedValue.trim())) {
    throw new Error('All result parameters must have an observed value before submitting for Pathologist verification.');
  }

  const hasCriticalValues = cleanResults.some(
    (r) => r.flag === 'critical_low' || r.flag === 'critical_high',
  );
  const hasAbnormalValues = cleanResults.some((r) => r.flag !== 'normal');
  const targetStatus: LabReportStatus = input.submitForVerification
    ? 'pending_verification'
    : 'draft';

  const reportId = existingReport?.id ? sanitizeId(existingReport.id) : generateSafeDocId('labrpt');
  const rawReportNumber = existingReport?.reportNumber
    ? normalizeCode(existingReport.reportNumber, 32)
    : '';
  const reportNumber =
    rawReportNumber.length >= 4 ? rawReportNumber : generateLabReportNumber();
  const labItems = order.items.filter((i) => i.investigationType === 'lab');
  const rawNames = (labItems.length > 0 ? labItems : order.items)
    .map((i) => clampStr(i.name, 140))
    .filter(Boolean)
    .slice(0, 25);
  const testNames = rawNames.length > 0 ? rawNames : ['Laboratory Investigation'];
  const testCategory = clampStr(labItems[0]?.categoryOrModality || 'General Pathology', 64) || 'General Pathology';
  const rawOrderNumber = normalizeCode(order.orderNumber, 32);
  const cleanOrderNumber = rawOrderNumber.length >= 4 ? rawOrderNumber : 'INV-0000';
  const cleanSampleId = sample?.id ? sanitizeId(sample.id) : '';
  const cleanSampleCode = sample?.sampleCode ? normalizeCode(sample.sampleCode, 32) : '';
  const cleanPatientUhid = normalizeCode(order.patientUhid, 32) || 'UHID';
  const cleanPatientName = clampStr(order.patientName, 120) || 'Patient';
  const cleanGender: GenderOption = ['Male', 'Female', 'Other'].includes(order.patientGender)
    ? order.patientGender
    : 'Other';
  const cleanTechName = clampStr(actor.name, 100) || 'Lab Technician';
  const cleanTechRemarks = clampStr(input.technicianRemarks, 400);

  const newPayload = {
    reportNumber,
    orderId: sanitizeId(order.id),
    orderNumber: cleanOrderNumber,
    sampleId: cleanSampleId,
    sampleCode: cleanSampleCode,
    patientId: sanitizeId(order.patientId),
    patientUhid: cleanPatientUhid,
    patientName: cleanPatientName,
    patientAge: Math.max(0, Math.min(130, Number(order.patientAge) || 0)),
    patientGender: cleanGender,
    referringDoctorId: sanitizeId(order.referringDoctorId),
    referringDoctorName: clampStr(order.referringDoctorName, 100),
    organizationId: sanitizeId(order.targetOrganizationId || DEFAULT_CLINIC_ORG_ID),
    organizationName: clampStr(order.targetOrganizationName || 'Pathology Lab', 120),
    consultationId: order.consultationId ? sanitizeId(order.consultationId) : '',
    rxNumber: order.rxNumber ? normalizeCode(order.rxNumber, 32) : '',
    testCategory,
    testNames,
    results: cleanResults,
    hasCriticalValues,
    hasAbnormalValues,
    technicianId: actor.uid,
    technicianName: cleanTechName,
    technicianRemarks: cleanTechRemarks,
    pathologistId: '',
    pathologistName: '',
    pathologistQualification: '',
    pathologistRegNumber: '',
    pathologistSignature: '',
    pathologistRemarks: '',
    verifiedAt: '',
    publishedAt: '',
    status: targetStatus,
    version: 1,
    createdBy: actor.uid,
  };

  let savedRecord: LabReportRecord;
  const ref = doc(db, 'labReports', reportId);
  const snap = existingReport?.id ? await getDoc(ref) : null;

  if (snap && snap.exists()) {
    const existingData = snap.data() as LabReportRecord;
    if (existingData.status === 'published' || existingData.status === 'verified') {
      throw new Error('This laboratory report is already verified and published.');
    }
    if (
      existingData.status === 'pending_verification' &&
      !isAdminRole(actor.role) &&
      actor.role !== 'pathologist'
    ) {
      throw new Error(
        'This report has already been submitted to the Pathologist verification queue and cannot be edited unless returned.',
      );
    }
    try {
      await updateDoc(ref, {
        sampleId: cleanSampleId || (existingData.sampleId ? sanitizeId(existingData.sampleId) : ''),
        sampleCode:
          cleanSampleCode ||
          (existingData.sampleCode ? normalizeCode(existingData.sampleCode, 32) : ''),
        results: cleanResults,
        hasCriticalValues,
        hasAbnormalValues,
        technicianId: actor.uid,
        technicianName: cleanTechName,
        technicianRemarks: cleanTechRemarks,
        status: targetStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `labReports/${reportId}`);
    }
  } else {
    assertValidLabReportCreatePayload(newPayload);
    try {
      await setDoc(ref, {
        ...newPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `labReports/${reportId}`);
    }
  }

  try {
    const refreshed = await getDoc(ref);
    if (refreshed.exists()) {
      savedRecord = { id: refreshed.id, ...refreshed.data() } as LabReportRecord;
    } else {
      savedRecord = { id: reportId, ...newPayload, createdAt: null, updatedAt: null };
    }
  } catch {
    savedRecord = { id: reportId, ...newPayload, createdAt: null, updatedAt: null };
  }

  // Update sample & investigation order states sequentially with distinct error contexts
  if (sample && sample.status !== 'in_testing' && sample.status !== 'completed') {
    const { updates: sampleUpdates } = buildSampleTransitionUpdate(
      actor,
      sample,
      'in_testing',
      input.submitForVerification ? 'Submitted results for verification' : 'Draft results saved',
    );
    try {
      await updateDoc(doc(db, 'labSamples', sample.id), sampleUpdates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `labSamples/${sample.id}`);
    }
  }

  const desiredOrderStatus = input.submitForVerification ? 'pending_verification' : 'draft_report';
  if (
    order.status !== desiredOrderStatus &&
    !['pending_verification', 'verified', 'published', 'synced', 'reviewed', 'cancelled'].includes(
      order.status,
    )
  ) {
    await updateOrderStatusInLab(
      actor,
      order,
      desiredOrderStatus,
      input.submitForVerification
        ? `Report ${reportNumber} submitted for pathologist verification${hasCriticalValues ? ' [CRITICAL VALUES]' : ''}`
        : `Draft report ${reportNumber} saved`,
    );
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: input.submitForVerification ? 'LAB_REPORT_SUBMITTED' : 'LAB_REPORT_DRAFT_SAVED',
    resourceType: 'labReports',
    resourceId: reportId,
    summary: `${input.submitForVerification ? 'Submitted' : 'Saved draft'} ${reportNumber} for ${order.orderNumber}${hasCriticalValues ? ' (Critical values flagged)' : ''}`,
  });

  return savedRecord;
}

export async function verifyAndPublishLabReport(
  actor: LabActorInfo,
  report: LabReportRecord,
  order: InvestigationOrderRecord | undefined,
  sample: LabSampleRecord | undefined,
  input: {
    pathologistName: string;
    pathologistQualification: string;
    pathologistRegNumber: string;
    pathologistSignature: string;
    pathologistRemarks: string;
  },
): Promise<LabReportRecord> {
  if (!input.pathologistName.trim()) {
    throw new Error('Verifying Pathologist name is required.');
  }
  if (!input.pathologistSignature.trim()) {
    throw new Error('Digital signature confirmation is required to verify and publish.');
  }

  const nowIso = new Date().toISOString();
  const ref = doc(db, 'labReports', report.id);

  let verifiedRecord: LabReportRecord;
  try {
    await updateDoc(ref, {
      pathologistId: actor.uid,
      pathologistName: clampStr(input.pathologistName, 100),
      pathologistQualification: clampStr(input.pathologistQualification, 100),
      pathologistRegNumber: clampStr(input.pathologistRegNumber, 64),
      pathologistSignature: clampStr(input.pathologistSignature, 140),
      pathologistRemarks: clampStr(input.pathologistRemarks, 400),
      verifiedAt: nowIso,
      publishedAt: nowIso,
      status: 'published',
      updatedAt: serverTimestamp(),
    });

    const refreshed = await getDoc(ref);
    verifiedRecord = refreshed.exists()
      ? ({ id: refreshed.id, ...refreshed.data() } as LabReportRecord)
      : {
          ...report,
          pathologistId: actor.uid,
          pathologistName: clampStr(input.pathologistName, 100),
          pathologistQualification: clampStr(input.pathologistQualification, 100),
          pathologistRegNumber: clampStr(input.pathologistRegNumber, 64),
          pathologistSignature: clampStr(input.pathologistSignature, 140),
          pathologistRemarks: clampStr(input.pathologistRemarks, 400),
          verifiedAt: nowIso,
          publishedAt: nowIso,
          status: 'published',
        };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `labReports/${report.id}`);
  }

  if (sample && sample.status !== 'completed') {
    const { updates: sampleUpdates } = buildSampleTransitionUpdate(
      actor,
      sample,
      'completed',
      `Verified & published under ${report.reportNumber}`,
    );
    try {
      await updateDoc(doc(db, 'labSamples', sample.id), sampleUpdates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `labSamples/${sample.id}`);
    }
  }

  if (order && !['published', 'synced', 'reviewed', 'cancelled'].includes(order.status)) {
    await updateOrderStatusInLab(
      actor,
      order,
      'published',
      `Verified & published ${report.reportNumber} by ${input.pathologistName}${input.pathologistRegNumber ? ` (Reg: ${input.pathologistRegNumber})` : ''}`,
    );
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'LAB_REPORT_VERIFIED_PUBLISHED',
    resourceType: 'labReports',
    resourceId: report.id,
    summary: `Verified & published ${report.reportNumber} (${report.orderNumber}) for ${report.patientUhid}${report.hasCriticalValues ? ' [CRITICAL ALERT]' : ''}`,
  });

  return verifiedRecord;
}

export async function returnLabReportToTechnician(
  actor: LabActorInfo,
  report: LabReportRecord,
  order: InvestigationOrderRecord | undefined,
  remarks: string,
): Promise<void> {
  const cleanRemarks = clampStr(remarks, 400);
  if (!cleanRemarks) {
    throw new Error('Please enter remarks explaining why the report is returned for revision.');
  }
  const ref = doc(db, 'labReports', report.id);
  try {
    await updateDoc(ref, {
      status: 'rejected',
      pathologistId: actor.uid,
      pathologistName: clampStr(actor.name, 100),
      pathologistRemarks: cleanRemarks,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `labReports/${report.id}`);
  }

  if (order && order.status === 'pending_verification') {
    await updateOrderStatusInLab(
      actor,
      order,
      'draft_report',
      `Returned by Pathologist: ${cleanRemarks}`,
    );
  }

  await recordAuditLog({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'LAB_REPORT_RETURNED',
    resourceType: 'labReports',
    resourceId: report.id,
    summary: `Returned ${report.reportNumber} to Lab Technician: ${cleanRemarks.slice(0, 120)}`,
  });
}

// =============================================================================
// 4. Laboratory Dashboard 10-Metric Analytics
// =============================================================================

export interface LabDashboardMetrics {
  totalRequests: number;
  newRequests: number;
  pendingSampleCollection: number;
  samplesCollected: number;
  testsInProgress: number;
  awaitingVerification: number;
  completedReports: number;
  criticalResults: number;
  pendingPaymentsCount: number;
  pendingPaymentsAmount: number;
  avgTurnaroundHours: number | null;
}

export function computeLabDashboardMetrics(
  orders: InvestigationOrderRecord[],
  samples: LabSampleRecord[],
  reports: LabReportRecord[],
  bills: BillRecord[],
): LabDashboardMetrics {
  const totalRequests = orders.length;
  const newRequests = orders.filter((o) => o.status === 'ordered').length;
  const pendingSampleCollection = orders.filter((o) =>
    ['ordered', 'accepted', 'scheduled', 'recollection_required'].includes(o.status),
  ).length;
  const samplesCollected = samples.filter((s) =>
    ['collected', 'received', 'accepted', 'in_testing'].includes(s.status),
  ).length;
  const testsInProgress = orders.filter((o) =>
    ['processing', 'draft_report'].includes(o.status),
  ).length;
  const pendingReportOrderIds = new Set(
    reports
      .filter((r) => r.status === 'pending_verification' || r.status === 'verified')
      .map((r) => r.orderId),
  );
  const awaitingVerification = new Set([
    ...orders
      .filter((o) => o.status === 'pending_verification' || o.status === 'verified')
      .map((o) => o.id),
    ...pendingReportOrderIds,
  ]).size;
  const completedReports = orders.filter((o) =>
    ['published', 'synced', 'reviewed'].includes(o.status),
  ).length;
  const criticalResults = reports.filter(
    (r) => r.hasCriticalValues && r.status !== 'rejected',
  ).length;

  // Pending payments cross-referenced with lab bills or linked order bills
  const labOrderPatientIds = new Set(orders.map((o) => o.patientId));
  const labBillIds = new Set(orders.map((o) => o.billId).filter(Boolean));
  const pendingLabBills = bills.filter((b) => {
    if (!['draft', 'pending', 'partial'].includes(b.paymentStatus)) return false;
    if (labBillIds.has(b.id)) return true;
    const hasLabLine = b.items?.some((it) => it.category === 'lab');
    return Boolean(hasLabLine && labOrderPatientIds.has(b.patientId));
  });
  const pendingPaymentsCount = pendingLabBills.length;
  const pendingPaymentsAmount = pendingLabBills.reduce(
    (acc, b) => acc + getEffectiveBillBalance(b),
    0,
  );

  // Average turnaround time (hours) from order creation to report verification
  const tatSamplesHours: number[] = [];
  for (const rpt of reports) {
    if (!rpt.verifiedAt) continue;
    const linkedOrder = orders.find((o) => o.id === rpt.orderId);
    const startMs =
      linkedOrder?.createdAt?.toMillis() ??
      (linkedOrder?.statusHistory?.[0]?.changedAt
        ? Date.parse(linkedOrder.statusHistory[0].changedAt)
        : NaN);
    const endMs = Date.parse(rpt.verifiedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      tatSamplesHours.push((endMs - startMs) / (1000 * 60 * 60));
    }
  }
  const avgTurnaroundHours =
    tatSamplesHours.length > 0
      ? Math.round((tatSamplesHours.reduce((a, b) => a + b, 0) / tatSamplesHours.length) * 10) / 10
      : null;

  return {
    totalRequests,
    newRequests,
    pendingSampleCollection,
    samplesCollected,
    testsInProgress,
    awaitingVerification,
    completedReports,
    criticalResults,
    pendingPaymentsCount,
    pendingPaymentsAmount,
    avgTurnaroundHours,
  };
}
