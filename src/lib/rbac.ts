import type {
  CustomRoleRecord,
  InvestigationLifecycleStatus,
  NavSection,
  OrganizationType,
  PermissionAction,
  PermissionMatrix,
  PermissionModule,
  StaffRoleRecord,
  UserRole,
} from '../types/clinic';

export const DEFAULT_CLINIC_ORG_ID = 'org_default_clinic';

export interface RoleDefinition {
  id: UserRole;
  label: string;
  shortLabel: string;
  group: 'Administration' | 'Clinical' | 'Laboratory' | 'Imaging' | 'Allied & Pharmacy' | 'Patient';
  description: string;
  defaultOrgTypes: OrganizationType[];
  allowedNav: NavSection[];
  defaultPermissions: PermissionMatrix;
}

export const ALL_PERMISSION_MODULES: Array<{ id: PermissionModule; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'appointments', label: 'Appointments & Queue' },
  { id: 'patients', label: 'Patient Registry' },
  { id: 'prescriptions', label: 'Prescriptions' },
  { id: 'investigations', label: 'Investigation Orders' },
  { id: 'laboratory', label: 'Laboratory Portal' },
  { id: 'imaging', label: 'Imaging & Radiology' },
  { id: 'dispatches', label: 'Prescription Dispatch' },
  { id: 'bills', label: 'Billing & Invoices' },
  { id: 'reports', label: 'Reports & Analytics' },
  { id: 'masters', label: 'Master Catalogs' },
  { id: 'organizations', label: 'Organisations' },
  { id: 'users_roles', label: 'Users & Custom Roles' },
  { id: 'settings', label: 'Clinic Settings' },
  { id: 'audit_logs', label: 'Audit Logs' },
  { id: 'patient_portal', label: 'Patient Portal' },
];

export const ALL_PERMISSION_ACTIONS: Array<{ id: PermissionAction; label: string }> = [
  { id: 'view', label: 'View' },
  { id: 'create', label: 'Create' },
  { id: 'edit', label: 'Edit' },
  { id: 'verify', label: 'Verify' },
  { id: 'approve', label: 'Approve' },
  { id: 'download', label: 'Download' },
  { id: 'publish', label: 'Publish' },
  { id: 'amend', label: 'Amend' },
];

const FULL_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'verify',
  'approve',
  'download',
  'publish',
  'amend',
];

export const ROLE_DEFINITIONS: Record<UserRole, RoleDefinition> = {
  super_admin: {
    id: 'super_admin',
    label: 'Super Admin',
    shortLabel: 'Super Admin',
    group: 'Administration',
    description: 'Platform-wide access across all organisations, custom roles, diagnostic portals, and audit trails.',
    defaultOrgTypes: ['clinic', 'pathology_lab', 'imaging_centre', 'physiotherapy_centre', 'pharmacy'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'prescriptions',
      'investigation-orders',
      'lab-requests',
      'imaging-requests',
      'dispatches',
      'bills',
      'reports',
      'master-medicines',
      'master-labs',
      'master-imaging',
      'master-procedures',
      'organizations',
      'users',
      'roles-permissions',
      'clinic-settings',
      'print-formats',
      'communication-settings',
      'audit-logs',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'create', 'edit'],
      patients: ['view', 'create', 'edit', 'download'],
      prescriptions: ['view', 'create', 'edit', 'download'],
      investigations: ['view', 'create', 'edit', 'approve', 'download'],
      laboratory: FULL_ACTIONS,
      imaging: FULL_ACTIONS,
      dispatches: ['view', 'create', 'edit'],
      bills: ['view', 'create', 'edit', 'approve', 'download'],
      reports: ['view', 'download'],
      masters: ['view', 'create', 'edit'],
      organizations: ['view', 'create', 'edit', 'approve'],
      users_roles: ['view', 'create', 'edit', 'approve'],
      settings: ['view', 'edit'],
      audit_logs: ['view', 'download'],
    },
  },
  admin: {
    id: 'admin',
    label: 'Administrator',
    shortLabel: 'Admin',
    group: 'Administration',
    description: 'Full clinic and multi-organisation administration (backward-compatible with Super Admin).',
    defaultOrgTypes: ['clinic', 'pathology_lab', 'imaging_centre', 'physiotherapy_centre', 'pharmacy'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'prescriptions',
      'investigation-orders',
      'lab-requests',
      'imaging-requests',
      'dispatches',
      'bills',
      'reports',
      'master-medicines',
      'master-labs',
      'master-imaging',
      'master-procedures',
      'organizations',
      'users',
      'roles-permissions',
      'clinic-settings',
      'print-formats',
      'communication-settings',
      'audit-logs',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'create', 'edit'],
      patients: ['view', 'create', 'edit', 'download'],
      prescriptions: ['view', 'create', 'edit', 'download'],
      investigations: ['view', 'create', 'edit', 'approve', 'download'],
      laboratory: FULL_ACTIONS,
      imaging: FULL_ACTIONS,
      dispatches: ['view', 'create', 'edit'],
      bills: ['view', 'create', 'edit', 'approve', 'download'],
      reports: ['view', 'download'],
      masters: ['view', 'create', 'edit'],
      organizations: ['view', 'create', 'edit', 'approve'],
      users_roles: ['view', 'create', 'edit', 'approve'],
      settings: ['view', 'edit'],
      audit_logs: ['view', 'download'],
    },
  },
  clinic_admin: {
    id: 'clinic_admin',
    label: 'Clinic Admin',
    shortLabel: 'Clinic Admin',
    group: 'Administration',
    description: 'Manages clinic staff, master catalogues, appointments, billing, and clinic settings.',
    defaultOrgTypes: ['clinic'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'prescriptions',
      'investigation-orders',
      'dispatches',
      'bills',
      'reports',
      'master-medicines',
      'master-labs',
      'master-imaging',
      'master-procedures',
      'organizations',
      'users',
      'roles-permissions',
      'clinic-settings',
      'print-formats',
      'communication-settings',
      'audit-logs',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'create', 'edit'],
      patients: ['view', 'create', 'edit', 'download'],
      prescriptions: ['view', 'download'],
      investigations: ['view', 'create', 'edit', 'download'],
      dispatches: ['view', 'create', 'edit'],
      bills: ['view', 'create', 'edit', 'approve', 'download'],
      reports: ['view', 'download'],
      masters: ['view', 'create', 'edit'],
      organizations: ['view', 'edit'],
      users_roles: ['view', 'create', 'edit'],
      settings: ['view', 'edit'],
      audit_logs: ['view', 'download'],
    },
  },
  doctor: {
    id: 'doctor',
    label: 'Doctor',
    shortLabel: 'Doctor',
    group: 'Clinical',
    description: 'Consultations, prescriptions, investigation orders, patient medical history, and clinical reviews.',
    defaultOrgTypes: ['clinic'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'prescriptions',
      'investigation-orders',
      'reports',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'create', 'edit'],
      patients: ['view', 'create', 'edit'],
      prescriptions: ['view', 'create', 'edit', 'download'],
      investigations: ['view', 'create', 'edit', 'download'],
      reports: ['view', 'download'],
    },
  },
  receptionist: {
    id: 'receptionist',
    label: 'Receptionist',
    shortLabel: 'Desk',
    group: 'Clinical',
    description: 'Patient registration, appointment booking, queue check-in/out, billing, and prescription dispatch.',
    defaultOrgTypes: ['clinic'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'dispatches',
      'bills',
      'reports',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'create', 'edit'],
      patients: ['view', 'create', 'edit'],
      dispatches: ['view', 'edit'],
      bills: ['view', 'create', 'edit', 'download'],
      reports: ['view'],
    },
  },
  nurse: {
    id: 'nurse',
    label: 'Nurse',
    shortLabel: 'Nurse',
    group: 'Clinical',
    description: 'Triage, patient check-in, vitals & allergy capture, and investigation tracking.',
    defaultOrgTypes: ['clinic'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
      'investigation-orders',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'edit'],
      patients: ['view', 'edit'],
      investigations: ['view'],
    },
  },
  lab_admin: {
    id: 'lab_admin',
    label: 'Lab Admin',
    shortLabel: 'Lab Admin',
    group: 'Laboratory',
    description: 'Laboratory dashboard, test master configuration, sample oversight, and lab operations.',
    defaultOrgTypes: ['pathology_lab'],
    allowedNav: [
      'dashboard',
      'lab-requests',
      'master-labs',
      'bills',
      'reports',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit', 'download'],
      laboratory: ['view', 'create', 'edit', 'download'],
      masters: ['view', 'create', 'edit'],
      bills: ['view', 'create', 'edit', 'download'],
      reports: ['view', 'download'],
    },
  },
  lab_technician: {
    id: 'lab_technician',
    label: 'Lab Technician',
    shortLabel: 'Lab Tech',
    group: 'Laboratory',
    description: 'Sample collection, barcode/QR tracking, sample acceptance/rejection, and draft result entry.',
    defaultOrgTypes: ['pathology_lab'],
    allowedNav: [
      'dashboard',
      'lab-requests',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit'],
      laboratory: ['view', 'create', 'edit'],
    },
  },
  pathologist: {
    id: 'pathologist',
    label: 'Pathologist',
    shortLabel: 'Pathologist',
    group: 'Laboratory',
    description: 'Clinical verification, digital signing, publication, and versioned amendment of laboratory reports.',
    defaultOrgTypes: ['pathology_lab'],
    allowedNav: [
      'dashboard',
      'lab-requests',
      'master-labs',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit', 'verify', 'approve', 'publish', 'download'],
      laboratory: ['view', 'edit', 'verify', 'approve', 'publish', 'amend', 'download'],
      masters: ['view'],
    },
  },
  imaging_admin: {
    id: 'imaging_admin',
    label: 'Imaging Admin',
    shortLabel: 'Imaging Admin',
    group: 'Imaging',
    description: 'Imaging centre operations, modality catalogue configuration, scheduling, and billing.',
    defaultOrgTypes: ['imaging_centre'],
    allowedNav: [
      'dashboard',
      'imaging-requests',
      'master-imaging',
      'bills',
      'reports',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit', 'download'],
      imaging: ['view', 'create', 'edit', 'download'],
      masters: ['view', 'create', 'edit'],
      bills: ['view', 'create', 'edit', 'download'],
      reports: ['view', 'download'],
    },
  },
  radiology_technician: {
    id: 'radiology_technician',
    label: 'Radiology Technician',
    shortLabel: 'Rad Tech',
    group: 'Imaging',
    description: 'Modality worklist, contrast/allergy verification, scan acquisition status, and study uploads.',
    defaultOrgTypes: ['imaging_centre'],
    allowedNav: [
      'dashboard',
      'imaging-requests',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit'],
      imaging: ['view', 'create', 'edit'],
    },
  },
  radiologist: {
    id: 'radiologist',
    label: 'Radiologist',
    shortLabel: 'Radiologist',
    group: 'Imaging',
    description: 'Structured imaging report authoring, verification, digital signing, publication, and amendment.',
    defaultOrgTypes: ['imaging_centre'],
    allowedNav: [
      'dashboard',
      'imaging-requests',
      'master-imaging',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      investigations: ['view', 'edit', 'verify', 'approve', 'publish', 'download'],
      imaging: ['view', 'create', 'edit', 'verify', 'approve', 'publish', 'amend', 'download'],
      masters: ['view'],
    },
  },
  physiotherapist: {
    id: 'physiotherapist',
    label: 'Physiotherapist',
    shortLabel: 'Physio',
    group: 'Allied & Pharmacy',
    description: 'Rehabilitation queue, physiotherapy progress notes, and patient care tracking.',
    defaultOrgTypes: ['physiotherapy_centre', 'clinic'],
    allowedNav: [
      'dashboard',
      'appointments',
      'patients',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      appointments: ['view', 'edit'],
      patients: ['view', 'edit'],
    },
  },
  pharmacist: {
    id: 'pharmacist',
    label: 'Pharmacist',
    shortLabel: 'Pharmacist',
    group: 'Allied & Pharmacy',
    description: 'Prescription dispensing queue, medicine formulary, and pharmacy billing.',
    defaultOrgTypes: ['pharmacy', 'clinic'],
    allowedNav: [
      'dashboard',
      'dispatches',
      'bills',
      'master-medicines',
    ],
    defaultPermissions: {
      dashboard: ['view'],
      dispatches: ['view', 'edit'],
      bills: ['view', 'create', 'edit', 'download'],
      masters: ['view'],
    },
  },
  patient: {
    id: 'patient',
    label: 'Patient',
    shortLabel: 'Patient',
    group: 'Patient',
    description: 'Personal health portal for appointments, prescriptions, and published diagnostic reports.',
    defaultOrgTypes: ['clinic'],
    allowedNav: ['patient-portal'],
    defaultPermissions: {
      patient_portal: ['view', 'download'],
    },
  },
};

export const ASSIGNABLE_ROLES: UserRole[] = [
  'super_admin',
  'clinic_admin',
  'doctor',
  'receptionist',
  'nurse',
  'lab_admin',
  'lab_technician',
  'pathologist',
  'imaging_admin',
  'radiology_technician',
  'radiologist',
  'physiotherapist',
  'pharmacist',
  'patient',
];

export const ORGANIZATION_TYPE_META: Record<
  OrganizationType,
  { label: string; shortLabel: string; codePrefix: string; accentClass: string }
> = {
  clinic: {
    label: 'Clinic / Hospital',
    shortLabel: 'Clinic',
    codePrefix: 'CLN',
    accentClass: 'text-teal-700 bg-teal-50 border-teal-200',
  },
  pathology_lab: {
    label: 'Pathology Laboratory',
    shortLabel: 'Lab',
    codePrefix: 'LAB',
    accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  },
  imaging_centre: {
    label: 'Imaging & Radiology Centre',
    shortLabel: 'Imaging',
    codePrefix: 'IMG',
    accentClass: 'text-sky-700 bg-sky-50 border-sky-200',
  },
  physiotherapy_centre: {
    label: 'Physiotherapy Centre',
    shortLabel: 'Physio',
    codePrefix: 'PHY',
    accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  },
  pharmacy: {
    label: 'Pharmacy',
    shortLabel: 'Pharmacy',
    codePrefix: 'PHM',
    accentClass: 'text-amber-700 bg-amber-50 border-amber-200',
  },
};

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin' || role === 'clinic_admin';
}

export function isSuperAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function isLabRole(role: UserRole | null | undefined): boolean {
  return role === 'lab_admin' || role === 'lab_technician' || role === 'pathologist';
}

export function isImagingRole(role: UserRole | null | undefined): boolean {
  return role === 'imaging_admin' || role === 'radiology_technician' || role === 'radiologist';
}

export function isDoctorRole(role: UserRole | null | undefined): boolean {
  return role === 'doctor';
}

export function isPatientRole(role: UserRole | null | undefined): boolean {
  return role === 'patient';
}

export function canAccessClinicalPrescriptions(role: UserRole | null | undefined): boolean {
  return isAdminRole(role) || role === 'doctor';
}

export function canManageLabMaster(role: UserRole | null | undefined): boolean {
  return isAdminRole(role) || role === 'lab_admin';
}

export function canManageImagingMaster(role: UserRole | null | undefined): boolean {
  return isAdminRole(role) || role === 'imaging_admin';
}

export function getRoleLabel(role: UserRole | null | undefined): string {
  if (!role) return 'Unassigned';
  return ROLE_DEFINITIONS[role]?.label || role;
}

export function getStaffRolesList(staff: StaffRoleRecord | null | undefined): UserRole[] {
  if (!staff) return [];
  const list = Array.isArray(staff.roles) && staff.roles.length > 0 ? staff.roles : [staff.role];
  const unique = Array.from(new Set(list.filter(Boolean)));
  return unique.length > 0 ? unique : [staff.role];
}

export function getEffectivePermissionMatrix(
  activeRole: UserRole,
  customRoles: CustomRoleRecord[] = [],
  assignedCustomRoleIds: string[] = [],
): PermissionMatrix {
  const base = ROLE_DEFINITIONS[activeRole]?.defaultPermissions || {};
  const merged: PermissionMatrix = {};
  for (const [mod, actions] of Object.entries(base)) {
    merged[mod as PermissionModule] = [...(actions || [])];
  }
  for (const crId of assignedCustomRoleIds) {
    const cr = customRoles.find((r) => r.id === crId && r.active);
    if (!cr) continue;
    for (const [mod, actions] of Object.entries(cr.permissions || {})) {
      const m = mod as PermissionModule;
      const existing = new Set(merged[m] || []);
      for (const act of actions || []) existing.add(act);
      merged[m] = Array.from(existing);
    }
  }
  return merged;
}

export function canPerformAction(
  activeRole: UserRole,
  module: PermissionModule,
  action: PermissionAction,
  customRoles: CustomRoleRecord[] = [],
  assignedCustomRoleIds: string[] = [],
): boolean {
  if (isSuperAdminRole(activeRole)) return true;
  const matrix = getEffectivePermissionMatrix(activeRole, customRoles, assignedCustomRoleIds);
  return Boolean(matrix[module]?.includes(action));
}

export function getAllowedNavForRole(
  activeRole: UserRole,
  customRoles: CustomRoleRecord[] = [],
  assignedCustomRoleIds: string[] = [],
): NavSection[] {
  const baseNav = new Set<NavSection>(ROLE_DEFINITIONS[activeRole]?.allowedNav || ['dashboard']);
  if (assignedCustomRoleIds.length > 0) {
    const matrix = getEffectivePermissionMatrix(activeRole, customRoles, assignedCustomRoleIds);
    if (matrix.appointments?.includes('view')) baseNav.add('appointments');
    if (matrix.patients?.includes('view')) baseNav.add('patients');
    if (matrix.prescriptions?.includes('view')) baseNav.add('prescriptions');
    if (matrix.investigations?.includes('view')) baseNav.add('investigation-orders');
    if (matrix.laboratory?.includes('view')) baseNav.add('lab-requests');
    if (matrix.imaging?.includes('view')) baseNav.add('imaging-requests');
    if (matrix.dispatches?.includes('view')) baseNav.add('dispatches');
    if (matrix.bills?.includes('view')) baseNav.add('bills');
    if (matrix.reports?.includes('view')) baseNav.add('reports');
    if (matrix.organizations?.includes('view')) baseNav.add('organizations');
    if (matrix.users_roles?.includes('view')) {
      baseNav.add('users');
      baseNav.add('roles-permissions');
    }
    if (matrix.audit_logs?.includes('view')) baseNav.add('audit-logs');
  }
  return Array.from(baseNav);
}

/**
 * 13-State Investigation Lifecycle Metadata & Strict Transition Table
 */
export const INVESTIGATION_STATUS_META: Record<
  InvestigationLifecycleStatus,
  { label: string; shortLabel: string; stepIndex: number; badgeClass: string }
> = {
  ordered: {
    label: 'Ordered',
    shortLabel: 'Ordered',
    stepIndex: 1,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  accepted: {
    label: 'Accepted by Diagnostic Centre',
    shortLabel: 'Accepted',
    stepIndex: 2,
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  scheduled: {
    label: 'Scheduled',
    shortLabel: 'Scheduled',
    stepIndex: 3,
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  sample_collected: {
    label: 'Sample Collected / Scan in Progress',
    shortLabel: 'Collected / Scan',
    stepIndex: 4,
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  sample_received: {
    label: 'Sample Received at Lab',
    shortLabel: 'Received',
    stepIndex: 5,
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  processing: {
    label: 'Testing / Processing',
    shortLabel: 'Processing',
    stepIndex: 6,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  draft_report: {
    label: 'Draft Report Prepared',
    shortLabel: 'Draft Report',
    stepIndex: 7,
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  pending_verification: {
    label: 'Pending Verification',
    shortLabel: 'Awaiting Verify',
    stepIndex: 8,
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  verified: {
    label: 'Verified',
    shortLabel: 'Verified',
    stepIndex: 9,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  published: {
    label: 'Published',
    shortLabel: 'Published',
    stepIndex: 10,
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  synced: {
    label: 'Synced to Patient History',
    shortLabel: 'Synced',
    stepIndex: 11,
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
  },
  reviewed: {
    label: 'Reviewed by Doctor',
    shortLabel: 'Reviewed',
    stepIndex: 12,
    badgeClass: 'bg-slate-800 text-white border-slate-800',
  },
  recollection_required: {
    label: 'Rejected / Recollection Required',
    shortLabel: 'Recollection',
    stepIndex: 4,
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  cancelled: {
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    stepIndex: 0,
    badgeClass: 'bg-slate-100 text-slate-500 border-slate-200',
  },
};

export const INVESTIGATION_TRANSITIONS: Record<
  InvestigationLifecycleStatus,
  InvestigationLifecycleStatus[]
> = {
  ordered: [
    'accepted',
    'scheduled',
    'sample_collected',
    'draft_report',
    'pending_verification',
    'recollection_required',
    'cancelled',
  ],
  accepted: [
    'scheduled',
    'sample_collected',
    'processing',
    'draft_report',
    'pending_verification',
    'recollection_required',
    'cancelled',
  ],
  scheduled: [
    'sample_collected',
    'processing',
    'draft_report',
    'pending_verification',
    'recollection_required',
    'cancelled',
  ],
  sample_collected: [
    'sample_received',
    'processing',
    'draft_report',
    'pending_verification',
    'recollection_required',
    'cancelled',
  ],
  recollection_required: ['sample_collected', 'draft_report', 'pending_verification', 'cancelled'],
  sample_received: ['processing', 'draft_report', 'pending_verification', 'recollection_required'],
  processing: ['draft_report', 'pending_verification', 'recollection_required'],
  draft_report: ['pending_verification', 'processing', 'verified', 'published', 'recollection_required'],
  pending_verification: ['verified', 'published', 'draft_report', 'recollection_required'],
  verified: ['published'],
  published: ['synced', 'reviewed'],
  synced: ['reviewed'],
  reviewed: [],
  cancelled: [],
};

export function getAllowedNextStatuses(
  current: InvestigationLifecycleStatus,
  actorRole: UserRole,
  orderType: 'lab' | 'imaging' | 'mixed',
): InvestigationLifecycleStatus[] {
  const raw = INVESTIGATION_TRANSITIONS[current] || [];
  return raw.filter((target) => {
    if (current === 'pending_verification') {
      return (
        isAdminRole(actorRole) ||
        actorRole === 'pathologist' ||
        actorRole === 'radiologist'
      );
    }
    if (target === 'sample_received' && orderType === 'imaging') return false;
    if (target === 'verified' || target === 'published') {
      return (
        isAdminRole(actorRole) ||
        actorRole === 'pathologist' ||
        actorRole === 'radiologist'
      );
    }
    if (target === 'reviewed') {
      return isAdminRole(actorRole) || actorRole === 'doctor';
    }
    if (target === 'cancelled') {
      return (
        isAdminRole(actorRole) ||
        actorRole === 'doctor' ||
        actorRole === 'lab_admin' ||
        actorRole === 'imaging_admin'
      );
    }
    return (
      isAdminRole(actorRole) ||
      isLabRole(actorRole) ||
      isImagingRole(actorRole) ||
      actorRole === 'doctor'
    );
  });
}

export const IMAGING_MODALITIES = [
  'X-Ray',
  'MRI',
  'CT Scan',
  'Ultrasound',
  'Doppler',
  'Mammography',
  'DEXA Scan',
  'ECG',
  'EMG',
  'NCV',
  'Other',
] as const;
