import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  FIREBASE_PROJECT_ID,
  isRealEmailAddress,
  isValidLoginId,
  normalizeLoginId,
  StaffAuthError,
} from '../../lib/firebase';
import {
  createStaffWithPassword,
  fetchAuditLogs,
  fetchMasterCatalogs,
  fetchStaffPrivateAdmin,
  fetchStaffRoles,
  resetStaffCredentialsAsAdmin,
  saveClinicSettings,
  saveMasterRecord,
  sendStaffPasswordResetEmailAsAdmin,
  syncEssentialMasterCatalog,
  updateStaffPasswordWithCurrentAsAdmin,
  upsertStaffMember,
} from '../../lib/clinicService';
import { saveEnhancedStaffUser } from '../../lib/platformService';
import {
  ASSIGNABLE_ROLES,
  DEFAULT_CLINIC_ORG_ID,
  getRoleLabel,
  getStaffRolesList,
  isAdminRole,
  ORGANIZATION_TYPE_META,
  ROLE_DEFINITIONS,
} from '../../lib/rbac';
import type {
  AuditLogRecord,
  MasterImagingRecord,
  MasterLabTestRecord,
  MasterMedicineRecord,
  MasterProcedureRecord,
  StaffPrivateRecord,
  StaffRoleRecord,
  UserRole,
} from '../../types/clinic';

function AdminOnlyGuard({ children }: { children: React.ReactNode }) {
  const { effectiveRole } = useAuth();
  if (!isAdminRole(effectiveRole)) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Administrator Permission Required</h2>
        <p className="mt-1 text-sm text-slate-600">
          This module is strictly restricted to verified Clinic Administrators.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  const array = new Uint32Array(12);
  crypto.getRandomValues(array);
  return Array.from(array, (n) => chars[n % chars.length]).join('');
}

function suggestNextLoginId(member: StaffRoleRecord, allRoles: StaffRoleRecord[]): string {
  const existing = new Set(
    allRoles.map((r) => (r.loginId || '').trim().toLowerCase()).filter(Boolean),
  );
  const baseRaw = member.loginId
    ? member.loginId.replace(/\d+$/, '')
    : member.displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 24) || `${member.role}.user`;
  const base = baseRaw.length >= 3 ? baseRaw.slice(0, 32) : `${baseRaw}01`;
  let counter = 2;
  let candidate = `${base}${counter}`;
  while (existing.has(candidate)) {
    counter += 1;
    candidate = `${base}${counter}`;
  }
  return candidate;
}

// =============================================================================
// 1. User Management (Staff Roles + User ID/Password + Isolated Staff PII)
// =============================================================================

export function UserManagementView({ onMutated }: { onMutated: () => void }) {
  const {
    user,
    effectiveRole,
    staffProfile,
    organizations,
    customRoles,
    refreshStaffDirectory,
  } = useAuth();
  const [roles, setRoles] = useState<StaffRoleRecord[]>([]);
  const [privateMap, setPrivateMap] = useState<Record<string, StaffPrivateRecord>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [orgFilter, setOrgFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffRoleRecord | null>(null);

  // Creation mode for new staff: User ID + Password (default) or Google UID / Directory
  const [authMode, setAuthMode] = useState<'password' | 'uid'>('password');

  // Form fields
  const [loginIdInput, setLoginIdInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [uidInput, setUidInput] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('doctor');
  const [extraRoles, setExtraRoles] = useState<UserRole[]>([]);
  const [assignedCustomRoleIds, setAssignedCustomRoleIds] = useState<string[]>([]);
  const [assignedOrgIds, setAssignedOrgIds] = useState<string[]>([DEFAULT_CLINIC_ORG_ID]);
  const [specialization, setSpecialization] = useState('');
  const [department, setDepartment] = useState('');
  const [qualification, setQualification] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [dailyAppointmentLimit, setDailyAppointmentLimit] = useState('');
  const [consultationFee, setConsultationFee] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalErrorCode, setModalErrorCode] = useState<string | null>(null);

  // Transient confirmation banner for newly created or reset User ID + Password credentials
  const [createdCredentials, setCreatedCredentials] = useState<{
    displayName: string;
    role: UserRole;
    loginId: string;
    password: string;
    note?: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Admin Reset Password modal state
  const [resetTarget, setResetTarget] = useState<StaffRoleRecord | null>(null);
  const [resetMode, setResetMode] = useState<'reissue' | 'update' | 'email'>('reissue');
  const [resetNewLoginId, setResetNewLoginId] = useState('');
  const [resetCurrentPw, setResetCurrentPw] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetEmailInput, setResetEmailInput] = useState('');
  const [resetShowPw, setResetShowPw] = useState(false);
  const [resetDeactivateOld, setResetDeactivateOld] = useState(true);
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [roleList, privList] = await Promise.all([
        fetchStaffRoles('admin'),
        fetchStaffPrivateAdmin(),
      ]);
      setRoles(roleList);
      const map: Record<string, StaffPrivateRecord> = {};
      for (const p of privList) {
        map[p.uid] = p;
      }
      setPrivateMap(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const openModal = (member: StaffRoleRecord | null) => {
    setEditing(member);
    setShowPassword(false);
    setPasswordInput('');
    if (member) {
      const priv = privateMap[member.uid];
      setAuthMode(member.authMethod === 'password' ? 'password' : 'uid');
      setLoginIdInput(member.loginId || '');
      setUidInput(member.uid);
      setDisplayName(member.displayName);
      setRole(member.role);
      setExtraRoles(getStaffRolesList(member).filter((r) => r !== member.role));
      setAssignedCustomRoleIds(member.customRoleIds || []);
      setAssignedOrgIds(
        member.organizationIds && member.organizationIds.length > 0
          ? member.organizationIds
          : [member.organizationId || organizations[0]?.id || DEFAULT_CLINIC_ORG_ID],
      );
      setSpecialization(member.specialization);
      setDepartment(member.department);
      setQualification(member.qualification || '');
      setRegistrationNumber(member.registrationNumber || priv?.licenseNumber || '');
      setActive(member.active);
      setEmail(priv?.email || '');
      setMobile(priv?.mobile || '');
      setLicenseNumber(priv?.licenseNumber || '');
      setDailyAppointmentLimit(
        member.dailyAppointmentLimit && member.dailyAppointmentLimit > 0
          ? String(member.dailyAppointmentLimit)
          : '',
      );
      setConsultationFee(
        member.consultationFee && member.consultationFee > 0 ? String(member.consultationFee) : '',
      );
    } else {
      setAuthMode('password');
      setLoginIdInput('');
      setUidInput('');
      setDisplayName('');
      setRole('doctor');
      setExtraRoles([]);
      setAssignedCustomRoleIds([]);
      setAssignedOrgIds([organizations[0]?.id || DEFAULT_CLINIC_ORG_ID]);
      setSpecialization('');
      setDepartment('General Medicine');
      setQualification('');
      setRegistrationNumber('');
      setActive(true);
      setEmail('');
      setMobile('');
      setLicenseNumber('');
      setDailyAppointmentLimit('');
      setConsultationFee('');
    }
    setModalError(null);
    setModalErrorCode(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      setModalError('Display name must be at least 2 characters.');
      setModalErrorCode(null);
      return;
    }

    if (!editing && authMode === 'password') {
      const cleanedId = normalizeLoginId(loginIdInput);
      if (!isValidLoginId(cleanedId)) {
        setModalError(
          'Login User ID must be 3–40 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
        );
        setModalErrorCode(null);
        return;
      }
      if (passwordInput.length < 6) {
        setModalError('Password must be at least 6 characters long.');
        setModalErrorCode(null);
        return;
      }
      if (roles.some((r) => r.loginId && r.loginId.toLowerCase() === cleanedId)) {
        setModalError('That Login User ID is already assigned to another staff member.');
        setModalErrorCode(null);
        return;
      }
    }

    setSaving(true);
    setModalError(null);
    setModalErrorCode(null);
    setError(null);
    try {
      const actor = {
        uid: user.uid,
        name: staffProfile?.displayName || user.displayName || 'Administrator',
        role: effectiveRole,
      };

      const allAssignedRoles = Array.from(new Set<UserRole>([role, ...extraRoles]));
      const hasDoctor = allAssignedRoles.includes('doctor');
      const parsedDailyLimit = hasDoctor
        ? Math.max(0, parseInt(dailyAppointmentLimit, 10) || 0)
        : 0;
      const parsedConsultFee = hasDoctor
        ? Math.max(0, parseFloat(consultationFee) || 0)
        : 0;
      const primaryOrgId = assignedOrgIds[0] || DEFAULT_CLINIC_ORG_ID;

      if (!editing && authMode === 'password') {
        const result = await saveEnhancedStaffUser(actor, {
          mode: 'create_password',
          loginId: loginIdInput,
          password: passwordInput,
          displayName,
          primaryRole: role,
          roles: allAssignedRoles,
          customRoleIds: assignedCustomRoleIds,
          organizationId: primaryOrgId,
          organizationIds: assignedOrgIds.length > 0 ? assignedOrgIds : [primaryOrgId],
          specialization,
          department,
          qualification,
          registrationNumber: registrationNumber || licenseNumber,
          active,
          email,
          mobile,
          licenseNumber: licenseNumber || registrationNumber,
          dailyAppointmentLimit: parsedDailyLimit,
          consultationFee: parsedConsultFee,
        });
        setCreatedCredentials({
          displayName: displayName.trim(),
          role,
          loginId: result.loginId || normalizeLoginId(loginIdInput),
          password: passwordInput,
        });
        setCopiedCreds(false);
        setPasswordInput('');
      } else {
        await saveEnhancedStaffUser(actor, {
          mode: 'upsert',
          uid: editing?.uid || (uidInput.trim() || undefined),
          loginId: editing?.loginId,
          displayName,
          primaryRole: role,
          roles: allAssignedRoles,
          customRoleIds: assignedCustomRoleIds,
          organizationId: primaryOrgId,
          organizationIds: assignedOrgIds.length > 0 ? assignedOrgIds : [primaryOrgId],
          specialization,
          department,
          qualification,
          registrationNumber: registrationNumber || licenseNumber,
          active,
          email,
          mobile,
          licenseNumber: licenseNumber || registrationNumber,
          dailyAppointmentLimit: parsedDailyLimit,
          consultationFee: parsedConsultFee,
          patientId: editing?.patientId,
          authMethod: editing?.authMethod || (uidInput.trim() ? 'google' : 'directory'),
        });
      }

      setModalOpen(false);
      await Promise.all([loadStaff(), refreshStaffDirectory()]);
      onMutated();
    } catch (err) {
      if (err instanceof StaffAuthError) {
        setModalError(err.message);
        setModalErrorCode(err.code);
      } else {
        setModalError(err instanceof Error ? err.message : 'Failed to save staff member.');
      }
    } finally {
      setSaving(false);
    }
  };

  const openResetModal = (member: StaffRoleRecord) => {
    const priv = privateMap[member.uid];
    const realEmail =
      (member.loginId && isRealEmailAddress(member.loginId) ? member.loginId : '') ||
      (priv?.email && isRealEmailAddress(priv.email) ? priv.email : '');
    setResetTarget(member);
    setResetMode(realEmail && !member.loginId ? 'email' : 'reissue');
    setResetNewLoginId(suggestNextLoginId(member, roles));
    setResetCurrentPw('');
    setResetNewPw(generateTemporaryPassword());
    setResetEmailInput(realEmail);
    setResetShowPw(true);
    setResetDeactivateOld(member.uid !== user.uid);
    setResetError(null);
    setResetSuccessMsg(null);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    setResetSuccessMsg(null);
    setResetSaving(true);

    const actor = {
      uid: user.uid,
      name: staffProfile?.displayName || user.displayName || 'Administrator',
      role: 'admin' as const,
    };

    try {
      if (resetMode === 'reissue') {
        const cleanedId = normalizeLoginId(resetNewLoginId);
        if (!isValidLoginId(cleanedId)) {
          setResetError(
            'New Login User ID must be 3–40 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
          );
          setResetSaving(false);
          return;
        }
        if (resetNewPw.length < 6) {
          setResetError('New password must be at least 6 characters long.');
          setResetSaving(false);
          return;
        }
        if (roles.some((r) => r.loginId && r.loginId.toLowerCase() === cleanedId)) {
          setResetError('That Login User ID is already in use. Choose another User ID.');
          setResetSaving(false);
          return;
        }

        const result = await resetStaffCredentialsAsAdmin(
          actor,
          resetTarget,
          privateMap[resetTarget.uid],
          {
            newLoginId: cleanedId,
            newPassword: resetNewPw,
            deactivateOldAccount: resetDeactivateOld,
          },
        );
        const transferParts: string[] = [];
        if (result.migratedPatients > 0) {
          transferParts.push(`${result.migratedPatients} assigned patient${result.migratedPatients === 1 ? '' : 's'}`);
        }
        if (result.migratedAppointments > 0) {
          transferParts.push(`${result.migratedAppointments} active appointment${result.migratedAppointments === 1 ? '' : 's'}`);
        }
        setCreatedCredentials({
          displayName: resetTarget.displayName,
          role: resetTarget.role,
          loginId: result.loginId,
          password: resetNewPw,
          note:
            transferParts.length > 0
              ? `Old login deactivated and ${transferParts.join(' & ')} transferred automatically.`
              : resetDeactivateOld && resetTarget.uid !== user.uid
                ? 'Old locked login has been deactivated automatically.'
                : undefined,
        });
        setCopiedCreds(false);
        setResetTarget(null);
        await Promise.all([loadStaff(), refreshStaffDirectory()]);
        onMutated();
      } else if (resetMode === 'update') {
        if (!resetCurrentPw) {
          setResetError('Enter the staff member’s current password.');
          setResetSaving(false);
          return;
        }
        if (resetNewPw.length < 6) {
          setResetError('New password must be at least 6 characters long.');
          setResetSaving(false);
          return;
        }
        await updateStaffPasswordWithCurrentAsAdmin(
          actor,
          resetTarget,
          resetCurrentPw,
          resetNewPw,
        );
        setCreatedCredentials({
          displayName: resetTarget.displayName,
          role: resetTarget.role,
          loginId: resetTarget.loginId || '',
          password: resetNewPw,
          note: 'Password updated in-place on the same User ID.',
        });
        setCopiedCreds(false);
        setResetTarget(null);
        onMutated();
      } else {
        await sendStaffPasswordResetEmailAsAdmin(actor, resetTarget, resetEmailInput);
        setResetSuccessMsg(
          `Password reset link sent to ${resetEmailInput.trim().toLowerCase()}. Ask the staff member to check their inbox.`,
        );
        onMutated();
      }
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setResetSaving(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return;
    const text = `Clinic Script Studio Login\nStaff: ${createdCredentials.displayName} (${createdCredentials.role})\nUser ID: ${createdCredentials.loginId}\nPassword: ${createdCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      // Clipboard fallback ignored if blocked by browser
    }
  };

  const filtered = roles.filter((r) => {
    const memberRoles = getStaffRolesList(r);
    const matchesRole = roleFilter === 'all' || memberRoles.includes(roleFilter);
    const memberOrgs = r.organizationIds?.length
      ? r.organizationIds
      : [r.organizationId || DEFAULT_CLINIC_ORG_ID];
    const matchesOrg = orgFilter === 'all' || memberOrgs.includes(orgFilter);
    return matchesRole && matchesOrg;
  });

  const orgNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const o of organizations) map[o.id] = o.name;
    return map;
  }, [organizations]);

  return (
    <AdminOnlyGuard>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">User Management</h1>
            <p className="mt-1 text-sm text-slate-600">
              Manage all 14 healthcare profiles, multi-role assignments, custom permissions, and clinic/lab/imaging centre associations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openModal(null)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            Add User
          </button>
        </div>

        {createdCredentials && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Login credentials created for {createdCredentials.displayName} ({getRoleLabel(createdCredentials.role)})
                </span>
              </div>
              <div className="text-xs text-emerald-800 font-mono pl-6 flex flex-wrap gap-x-5 gap-y-1">
                <span>User ID: {createdCredentials.loginId}</span>
                <span>Password: {createdCredentials.password}</span>
              </div>
              <p className="text-xs text-emerald-700 pl-6">
                {createdCredentials.note ? `${createdCredentials.note} ` : ''}
                Copy and share these credentials now — passwords are not stored in plain text and cannot be viewed again.
              </p>
            </div>
            <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedCreds ? 'Copied' : 'Copy Credentials'}
              </button>
              <button
                type="button"
                onClick={() => setCreatedCredentials(null)}
                className="p-1.5 text-emerald-700 hover:text-emerald-950 rounded-md"
                aria-label="Dismiss credentials banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700"
              >
                <option value="all">All 14 Profiles</option>
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_DEFINITIONS[r].label}
                  </option>
                ))}
                <option value="admin">Legacy Admin</option>
              </select>
              {organizations.length > 0 && (
                <select
                  value={orgFilter}
                  onChange={(e) => setOrgFilter(e.target.value)}
                  className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700"
                >
                  <option value="all">All Organisations</option>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({ORGANIZATION_TYPE_META[o.type].shortLabel})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{filtered.length} user records</span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No user records found for the selected filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">User</th>
                    <th className="py-2.5 px-4">Login Access</th>
                    <th className="py-2.5 px-4">Roles &amp; Organisation</th>
                    <th className="py-2.5 px-4">Department / Credentials</th>
                    <th className="py-2.5 px-4">Contact</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-5 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((m) => {
                    const priv = privateMap[m.uid];
                    const assignedRoles = getStaffRolesList(m);
                    const orgIds = m.organizationIds?.length
                      ? m.organizationIds
                      : m.organizationId
                        ? [m.organizationId]
                        : [];
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">{m.displayName}</div>
                          <div className="font-mono text-[11px] text-slate-400">{m.uid}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {m.loginId ? (
                            <div>
                              <div className="font-mono font-medium text-teal-800">{m.loginId}</div>
                              <div className="text-[11px] text-slate-400">User ID &amp; Password</div>
                            </div>
                          ) : (
                            <div className="text-slate-500">
                              {m.authMethod === 'directory' ? 'Directory Only' : 'Google / UID'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium text-slate-800">
                            {assignedRoles.map((r) => getRoleLabel(r)).join(', ')}
                          </div>
                          {orgIds.length > 0 && (
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[220px]">
                              {orgIds.map((oid) => orgNameMap[oid] || oid).join(' · ')}
                            </div>
                          )}
                          {(m.customRoleIds || []).length > 0 && (
                            <div className="text-[11px] text-teal-700 mt-0.5">
                              +{m.customRoleIds!.length} custom role(s)
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>{m.department || '—'}</div>
                          <div className="text-slate-400">
                            {[m.qualification, m.specialization].filter(Boolean).join(' · ') || '—'}
                          </div>
                          {(m.role === 'doctor' || assignedRoles.includes('doctor')) &&
                          (m.dailyAppointmentLimit || m.consultationFee) ? (
                            <div className="text-[11px] font-mono text-teal-800 tabular-nums mt-0.5">
                              {m.dailyAppointmentLimit ? `Cap ${m.dailyAppointmentLimit}/day` : ''}
                              {m.dailyAppointmentLimit && m.consultationFee ? ' · ' : ''}
                              {m.consultationFee ? `Fee ₹${m.consultationFee}` : ''}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>{priv?.email || priv?.mobile || '—'}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {m.registrationNumber || priv?.licenseNumber || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          <span className={m.active ? 'text-emerald-700' : 'text-slate-400'}>
                            {m.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openResetModal(m)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-950"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              Reset Password
                            </button>
                            <button
                              type="button"
                              onClick={() => openModal(m)}
                              className="text-xs font-medium text-teal-700 hover:text-teal-900"
                            >
                              Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {modalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-6 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  {editing ? 'Edit Staff Member' : 'Add Staff Member'}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSave} className="p-6 space-y-4">
                {!editing ? (
                  <div className="space-y-3">
                    <div>
                      <span className="block text-xs font-medium text-slate-700 mb-1.5">Login Method</span>
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setAuthMode('password')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                            authMode === 'password'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          User ID &amp; Password
                        </button>
                        <button
                          type="button"
                          onClick={() => setAuthMode('uid')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                            authMode === 'uid'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Google UID / Directory
                        </button>
                      </div>
                    </div>

                    {authMode === 'password' ? (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Login User ID <span className="text-red-600">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={loginIdInput}
                            onChange={(e) => setLoginIdInput(e.target.value)}
                            placeholder="e.g. dr.sharma or rec01"
                            maxLength={40}
                            className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                          />
                          <p className="mt-1 text-[11px] text-slate-500">
                            3–40 characters (letters, numbers, ., _, -). No email required.
                          </p>
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs font-medium text-slate-700">
                              Password <span className="text-red-600">*</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setPasswordInput(generateTemporaryPassword());
                                setShowPassword(true);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Generate
                            </button>
                          </div>
                          <div className="relative">
                            <input
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              value={passwordInput}
                              onChange={(e) => setPasswordInput(e.target.value)}
                              placeholder="Minimum 6 characters"
                              autoComplete="new-password"
                              className="w-full pl-3 pr-10 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Firebase Auth UID (Optional — leave blank for directory record)
                        </label>
                        <input
                          type="text"
                          value={uidInput}
                          onChange={(e) => setUidInput(e.target.value)}
                          placeholder="Paste Google user UID to bind Google login"
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium text-slate-700">
                        {editing.loginId ? 'Login User ID: ' : 'Account UID: '}
                      </span>
                      <span className="font-mono text-slate-900">{editing.loginId || editing.uid}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const target = editing;
                        setModalOpen(false);
                        openResetModal(target);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-950 whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Reset Password
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Dr. Ananya Sharma"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Primary Role
                    </label>
                    <select
                      value={role}
                      onChange={(e) => {
                        const next = e.target.value as UserRole;
                        setRole(next);
                        setExtraRoles((prev) => prev.filter((r) => r !== next));
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    >
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_DEFINITIONS[r].label} ({ROLE_DEFINITIONS[r].group})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Multi-Role & Custom Role Assignment */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <div className="text-xs font-medium text-slate-700">
                    Additional Assigned Roles (Multi-Role Support)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ASSIGNABLE_ROLES.filter((r) => r !== role && r !== 'patient').map((r) => {
                      const checked = extraRoles.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() =>
                            setExtraRoles((prev) =>
                              prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r],
                            )
                          }
                          className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                            checked
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {ROLE_DEFINITIONS[r].shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  {customRoles.length > 0 && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="text-xs font-medium text-slate-700 mb-1.5">
                        Custom Permission Roles
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {customRoles
                          .filter((cr) => cr.active)
                          .map((cr) => {
                            const checked = assignedCustomRoleIds.includes(cr.id);
                            return (
                              <button
                                key={cr.id}
                                type="button"
                                onClick={() =>
                                  setAssignedCustomRoleIds((prev) =>
                                    prev.includes(cr.id)
                                      ? prev.filter((x) => x !== cr.id)
                                      : [...prev, cr.id],
                                  )
                                }
                                className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                                  checked
                                    ? 'bg-indigo-700 text-white border-indigo-700'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                {cr.name}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Associated Organisations */}
                {organizations.length > 0 && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="text-xs font-medium text-slate-700">
                      Associated Clinics, Labs &amp; Diagnostic Centres
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {organizations.map((org) => {
                        const checked = assignedOrgIds.includes(org.id);
                        return (
                          <button
                            key={org.id}
                            type="button"
                            onClick={() =>
                              setAssignedOrgIds((prev) => {
                                if (prev.includes(org.id)) {
                                  return prev.length > 1 ? prev.filter((id) => id !== org.id) : prev;
                                }
                                return [...prev, org.id];
                              })
                            }
                            className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                              checked
                                ? 'bg-teal-50 text-teal-900 border-teal-400 font-medium'
                                : 'bg-white text-slate-600 border-slate-200'
                            }`}
                          >
                            {org.name} ({ORGANIZATION_TYPE_META[org.type].shortLabel})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                    <input
                      type="text"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Specialization</label>
                    <input
                      type="text"
                      value={specialization}
                      onChange={(e) => setSpecialization(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Qualification (e.g. MD Pathology, MBBS)
                    </label>
                    <input
                      type="text"
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      placeholder="MD / DNB / BSc MLT"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Medical / Council Registration #
                    </label>
                    <input
                      type="text"
                      value={registrationNumber}
                      onChange={(e) => setRegistrationNumber(e.target.value)}
                      maxLength={64}
                      placeholder="MCI / State Council Reg #"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Not required for User ID login"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mobile (Optional)
                    </label>
                    <input
                      type="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      maxLength={24}
                      placeholder="+1 555-201-4400"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                {(role === 'doctor' || extraRoles.includes('doctor')) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Daily Appointment Limit (0 = Clinic Default)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        value={dailyAppointmentLimit}
                        onChange={(e) => setDailyAppointmentLimit(e.target.value)}
                        placeholder="e.g., 30"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Consultation Fee (₹, 0 = Clinic Default)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={consultationFee}
                        onChange={(e) => setConsultationFee(e.target.value)}
                        placeholder="e.g., 500"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Active account (permitted to sign in and appear in assignments)</span>
                </label>

                {modalError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 space-y-1.5 break-words">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="min-w-0 flex-1">{modalError}</span>
                    </div>
                    {modalErrorCode === 'auth/operation-not-allowed' && (
                      <p className="pl-6 text-[11px] text-red-800">
                        Enable <strong>Email/Password</strong> in{' '}
                        <a
                          href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline font-medium"
                        >
                          Firebase Authentication Sign-in Methods
                        </a>
                        , then click Save again.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                  >
                    {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Staff Account'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {resetTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-6 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Reset Staff Password
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {resetTarget.displayName} ({resetTarget.role})
                    {resetTarget.loginId ? ` · Current ID: ${resetTarget.loginId}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                  aria-label="Close reset password modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleResetPasswordSubmit} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('reissue');
                      setResetError(null);
                      setResetSuccessMsg(null);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      resetMode === 'reissue'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Forgot Password
                  </button>
                  <button
                    type="button"
                    disabled={!resetTarget.loginId}
                    onClick={() => {
                      setResetMode('update');
                      setResetError(null);
                      setResetSuccessMsg(null);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-40 ${
                      resetMode === 'update'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Change In-Place
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('email');
                      setResetError(null);
                      setResetSuccessMsg(null);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      resetMode === 'email'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Send Reset Email
                  </button>
                </div>

                {resetMode === 'reissue' && (
                  <div className="space-y-3.5">
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed">
                      Issues a fresh User ID &amp; Password immediately — no old password needed. Their profile, role
                      {resetTarget.role === 'doctor' ? ', assigned patients, and active appointments' : ''} will transfer automatically.
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        New Login User ID <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={resetNewLoginId}
                        onChange={(e) => setResetNewLoginId(e.target.value)}
                        maxLength={40}
                        placeholder="e.g. dr.sharma2"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          New Password <span className="text-red-600">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetNewPw(generateTemporaryPassword());
                            setResetShowPw(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Generate
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={resetShowPw ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={resetNewPw}
                          onChange={(e) => setResetNewPw(e.target.value)}
                          autoComplete="new-password"
                          className="w-full pl-3 pr-10 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => setResetShowPw((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                          aria-label={resetShowPw ? 'Hide password' : 'Show password'}
                        >
                          {resetShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    {resetTarget.uid !== user.uid && (
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={resetDeactivateOld}
                          onChange={(e) => setResetDeactivateOld(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        <span>Deactivate old locked login automatically</span>
                      </label>
                    )}
                  </div>
                )}

                {resetMode === 'update' && (
                  <div className="space-y-3.5">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                      Keeps the exact same User ID (<span className="font-mono font-medium text-slate-900">{resetTarget.loginId}</span>). Requires the staff member’s current password.
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Current Password <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={resetCurrentPw}
                        onChange={(e) => setResetCurrentPw(e.target.value)}
                        autoComplete="off"
                        placeholder="Enter current password"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          New Password (min 6 characters) <span className="text-red-600">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetNewPw(generateTemporaryPassword());
                            setResetShowPw(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Generate
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={resetShowPw ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={resetNewPw}
                          onChange={(e) => setResetNewPw(e.target.value)}
                          autoComplete="new-password"
                          className="w-full pl-3 pr-10 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => setResetShowPw((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                          aria-label={resetShowPw ? 'Hide password' : 'Show password'}
                        >
                          {resetShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {resetMode === 'email' && (
                  <div className="space-y-3">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
                      Sends a Firebase password reset link to a real email login account. (For internal User IDs without a real inbox, use <strong>Forgot Password</strong> mode instead.)
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Staff Account Email <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={resetEmailInput}
                        onChange={(e) => setResetEmailInput(e.target.value)}
                        placeholder="doctor@clinic.org"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {resetError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                {resetSuccessMsg && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetSuccessMsg}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/users`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                  >
                    Firebase Auth Console
                  </a>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setResetTarget(null)}
                      className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={resetSaving}
                      className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                    >
                      {resetSaving
                        ? 'Processing...'
                        : resetMode === 'reissue'
                          ? 'Issue New Credentials'
                          : resetMode === 'update'
                            ? 'Update Password'
                            : 'Send Reset Link'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AdminOnlyGuard>
  );
}

// =============================================================================
// 2. Clinic & Communication Settings
// =============================================================================

export function ClinicSettingsView({
  mode,
  onSaved,
}: {
  mode: 'clinic' | 'communication';
  onSaved: () => void;
}) {
  const { user, staffProfile, clinicSettings, refreshSettings } = useAuth();
  const [form, setForm] = useState({
    clinicName: clinicSettings.clinicName,
    clinicCode: clinicSettings.clinicCode,
    uhidPrefix: clinicSettings.uhidPrefix,
    address: clinicSettings.address,
    phone: clinicSettings.phone,
    email: clinicSettings.email,
    whatsappEnabled: clinicSettings.whatsappEnabled,
    smsEnabled: clinicSettings.smsEnabled,
    emailEnabled: clinicSettings.emailEnabled,
    autoDispatchOnFinalize: clinicSettings.autoDispatchOnFinalize,
    senderLabel: clinicSettings.senderLabel,
    defaultDailyAppointmentLimit: clinicSettings.defaultDailyAppointmentLimit ?? 30,
    avgConsultationMinutes: clinicSettings.avgConsultationMinutes ?? 15,
    defaultConsultationFee: clinicSettings.defaultConsultationFee ?? 500,
    autoConfirmAppointments: clinicSettings.autoConfirmAppointments !== false,
    autoGenerateInvoiceOnCheckout: clinicSettings.autoGenerateInvoiceOnCheckout !== false,
  });
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm({
      clinicName: clinicSettings.clinicName,
      clinicCode: clinicSettings.clinicCode,
      uhidPrefix: clinicSettings.uhidPrefix,
      address: clinicSettings.address,
      phone: clinicSettings.phone,
      email: clinicSettings.email,
      whatsappEnabled: clinicSettings.whatsappEnabled,
      smsEnabled: clinicSettings.smsEnabled,
      emailEnabled: clinicSettings.emailEnabled,
      autoDispatchOnFinalize: clinicSettings.autoDispatchOnFinalize,
      senderLabel: clinicSettings.senderLabel,
      defaultDailyAppointmentLimit: clinicSettings.defaultDailyAppointmentLimit ?? 30,
      avgConsultationMinutes: clinicSettings.avgConsultationMinutes ?? 15,
      defaultConsultationFee: clinicSettings.defaultConsultationFee ?? 500,
      autoConfirmAppointments: clinicSettings.autoConfirmAppointments !== false,
      autoGenerateInvoiceOnCheckout: clinicSettings.autoGenerateInvoiceOnCheckout !== false,
    });
  }, [clinicSettings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedOk(false);
    setError(null);
    try {
      await saveClinicSettings(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: 'admin',
        },
        form,
      );
      await refreshSettings();
      setSavedOk(true);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminOnlyGuard>
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {mode === 'clinic' ? 'Clinic Settings' : 'Communication Settings'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'clinic'
              ? 'Manage facility metadata, clinic identifier, and UHID numbering prefix.'
              : 'Configure authorized prescription delivery channels for front-desk dispatch.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {mode === 'clinic' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Clinic Name</label>
                <input
                  type="text"
                  value={form.clinicName}
                  onChange={(e) => setForm({ ...form, clinicName: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Clinic Code</label>
                  <input
                    type="text"
                    value={form.clinicCode}
                    onChange={(e) => setForm({ ...form, clinicCode: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">UHID Prefix</label>
                  <input
                    type="text"
                    maxLength={12}
                    value={form.uhidPrefix}
                    onChange={(e) => setForm({ ...form, uhidPrefix: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Clinic Address</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Front Desk Phone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Official Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Queue, Scheduling &amp; Auto-Billing Defaults
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Controls daily appointment limits, wait-time calculations, automatic booking confirmations, and check-out invoicing.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Daily Limit / Doctor
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={form.defaultDailyAppointmentLimit}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          defaultDailyAppointmentLimit: Math.max(
                            1,
                            Math.min(300, parseInt(e.target.value, 10) || 30),
                          ),
                        })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Avg Consult Time (Mins)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={form.avgConsultationMinutes}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          avgConsultationMinutes: Math.max(
                            5,
                            Math.min(120, parseInt(e.target.value, 10) || 15),
                          ),
                        })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Consultation Fee (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={form.defaultConsultationFee}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          defaultConsultationFee: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="flex items-start gap-3 p-3.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={form.autoConfirmAppointments}
                      onChange={(e) =>
                        setForm({ ...form, autoConfirmAppointments: e.target.checked })
                      }
                      className="mt-1 rounded border-slate-300 text-teal-700"
                    />
                    <div>
                      <div className="text-sm font-medium text-slate-900">
                        Automatic Appointment Confirmation
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Automatically marks new non-waitlist bookings as Confirmed with timestamp and logs confirmation.
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 p-3.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={form.autoGenerateInvoiceOnCheckout}
                      onChange={(e) =>
                        setForm({ ...form, autoGenerateInvoiceOnCheckout: e.target.checked })
                      }
                      className="mt-1 rounded border-slate-300 text-teal-700"
                    />
                    <div>
                      <div className="text-sm font-medium text-slate-900">
                        Auto-Generate Invoice on Patient Check-Out
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Creates a pending consultation invoice automatically when an appointment is checked out without an existing bill.
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Authorized Sender Display Name
                </label>
                <input
                  type="text"
                  value={form.senderLabel}
                  onChange={(e) => setForm({ ...form, senderLabel: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div className="space-y-3 pt-2">
                {[
                  { key: 'whatsappEnabled' as const, label: 'Enable WhatsApp Prescription Sharing', desc: 'Allows front-desk staff to dispatch finalized Rx notifications via WhatsApp.' },
                  { key: 'smsEnabled' as const, label: 'Enable SMS Dispatch Notifications', desc: 'Allows SMS delivery confirmations to patient registered mobile.' },
                  { key: 'emailEnabled' as const, label: 'Enable Email Delivery', desc: 'Allows secure PDF link sharing via clinic email.' },
                  { key: 'autoDispatchOnFinalize' as const, label: 'Mark Ready for Dispatch Automatically', desc: 'Automatically places finalized prescriptions into the Ready queue.' },
                ].map((toggle) => (
                  <label
                    key={toggle.key}
                    className="flex items-start gap-3 p-3.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={form[toggle.key]}
                      onChange={(e) => setForm({ ...form, [toggle.key]: e.target.checked })}
                      className="mt-1 rounded border-slate-300 text-teal-700"
                    />
                    <div>
                      <div className="text-sm font-medium text-slate-900">{toggle.label}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{toggle.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {savedOk && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Settings saved to Firestore and logged in the audit trail.</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </AdminOnlyGuard>
  );
}

// =============================================================================
// 3. Master Catalog Manager (Medicines, Labs, Imaging, Procedures)
// =============================================================================

export type MasterType = 'medicines' | 'labs' | 'imaging' | 'procedures';

const MASTER_META: Record<
  MasterType,
  {
    title: string;
    subtitle: string;
    collection: 'masterMedicines' | 'masterLabTests' | 'masterImaging' | 'masterProcedures';
    codePrefix: string;
  }
> = {
  medicines: {
    title: 'Medicine Master',
    subtitle: 'Active formulary items available in the prescription composer.',
    collection: 'masterMedicines',
    codePrefix: 'MED',
  },
  labs: {
    title: 'Laboratory Master',
    subtitle: 'Authorized pathology and biochemistry investigations with turnaround hours.',
    collection: 'masterLabTests',
    codePrefix: 'LAB',
  },
  imaging: {
    title: 'Imaging Master',
    subtitle: 'Radiology modalities and anatomical studies.',
    collection: 'masterImaging',
    codePrefix: 'IMG',
  },
  procedures: {
    title: 'Procedure Master',
    subtitle: 'Outpatient clinical and diagnostic procedures.',
    collection: 'masterProcedures',
    codePrefix: 'PRC',
  },
};

export function MasterCatalogView({
  type,
  onMutated,
}: {
  type: MasterType;
  onMutated: () => void;
}) {
  const { user, staffProfile } = useAuth();
  const meta = MASTER_META[type];
  const [items, setItems] = useState<
    Array<MasterMedicineRecord | MasterLabTestRecord | MasterImagingRecord | MasterProcedureRecord>
  >([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  // Unified form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fieldA, setFieldA] = useState(''); // genericName / category / modality / department
  const [fieldB, setFieldB] = useState(''); // form / sampleType / bodyPart / durationMinutes
  const [fieldC, setFieldC] = useState(''); // strength / turnaroundHours
  const [fieldD, setFieldD] = useState(''); // category (medicines)
  const [active, setActive] = useState(true);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catalogs = await fetchMasterCatalogs('admin');
      if (type === 'medicines') setItems(catalogs.medicines);
      else if (type === 'labs') setItems(catalogs.labTests);
      else if (type === 'imaging') setItems(catalogs.imaging);
      else setItems(catalogs.procedures);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load master records.');
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const openEditor = (
    item?: MasterMedicineRecord | MasterLabTestRecord | MasterImagingRecord | MasterProcedureRecord,
  ) => {
    if (!item) {
      setEditingId(undefined);
      setCode(`${meta.codePrefix}-${String(items.length + 101)}`);
      setName('');
      setFieldA('');
      setFieldB(type === 'procedures' ? '20' : '');
      setFieldC(type === 'labs' ? '6' : '');
      setFieldD('');
      setActive(true);
    } else {
      setEditingId(item.id);
      setCode(item.code);
      setName(item.name);
      setActive(item.active);
      if (type === 'medicines') {
        const m = item as MasterMedicineRecord;
        setFieldA(m.genericName);
        setFieldB(m.form);
        setFieldC(m.strength);
        setFieldD(m.category);
      } else if (type === 'labs') {
        const l = item as MasterLabTestRecord;
        setFieldA(l.category);
        setFieldB(l.sampleType);
        setFieldC(String(l.turnaroundHours));
      } else if (type === 'imaging') {
        const i = item as MasterImagingRecord;
        setFieldA(i.modality);
        setFieldB(i.bodyPart);
      } else {
        const p = item as MasterProcedureRecord;
        setFieldA(p.department);
        setFieldB(String(p.durationMinutes));
      }
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      let fields: Record<string, string | number | boolean> = { code, name, active };
      if (type === 'medicines') {
        fields = {
          code,
          name,
          genericName: fieldA || name,
          form: fieldB || 'Tablet',
          strength: fieldC || 'Standard',
          category: fieldD || 'General',
          active,
        };
      } else if (type === 'labs') {
        fields = {
          code,
          name,
          category: fieldA || 'General',
          sampleType: fieldB || 'Serum',
          turnaroundHours: Math.max(0, Math.min(720, Number(fieldC) || 0)),
          active,
        };
      } else if (type === 'imaging') {
        fields = {
          code,
          name,
          modality: fieldA || 'X-Ray',
          bodyPart: fieldB || 'General',
          active,
        };
      } else {
        fields = {
          code,
          name,
          department: fieldA || 'Outpatient',
          durationMinutes: Math.max(0, Math.min(600, Number(fieldB) || 0)),
          active,
        };
      }

      await saveMasterRecord(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: 'admin',
        },
        meta.collection,
        editingId,
        fields,
      );
      setModalOpen(false);
      await loadItems();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save master record.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportEssential = async () => {
    setImporting(true);
    setError(null);
    setImportNotice(null);
    try {
      const result = await syncEssentialMasterCatalog(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: 'admin',
        },
        type,
      );
      await loadItems();
      onMutated();
      setImportNotice(
        result.addedCount > 0
          ? `Added ${result.addedCount} essential ${meta.title.toLowerCase()} records (${result.skippedCount} already existed).`
          : `All ${result.skippedCount} essential ${meta.title.toLowerCase()} records are already in your catalog.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import essential catalog records.');
    } finally {
      setImporting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      if (item.code.toLowerCase().includes(q) || item.name.toLowerCase().includes(q)) return true;
      if (type === 'medicines') {
        const m = item as MasterMedicineRecord;
        return (
          m.genericName.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.form.toLowerCase().includes(q)
        );
      }
      if (type === 'labs') {
        const l = item as MasterLabTestRecord;
        return (
          l.category.toLowerCase().includes(q) || l.sampleType.toLowerCase().includes(q)
        );
      }
      if (type === 'imaging') {
        const i = item as MasterImagingRecord;
        return (
          i.modality.toLowerCase().includes(q) || i.bodyPart.toLowerCase().includes(q)
        );
      }
      const p = item as MasterProcedureRecord;
      return p.department.toLowerCase().includes(q);
    });
  }, [items, search, type]);

  return (
    <AdminOnlyGuard>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{meta.title}</h1>
            <p className="mt-1 text-sm text-slate-600">{meta.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleImportEssential()}
              disabled={importing}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4 text-teal-700" />
              {importing ? 'Importing...' : 'Load Essential List'}
            </button>
            <button
              type="button"
              onClick={() => openEditor()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Record
            </button>
          </div>
        </div>

        {importNotice && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{importNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setImportNotice(null)}
              className="text-emerald-600 hover:text-emerald-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code, name, or category..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {filtered.filter((i) => i.active).length} active / {filtered.length} total
            </span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No master records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Code</th>
                    <th className="py-2.5 px-4">Name</th>
                    <th className="py-2.5 px-4">Details</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-5 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => {
                    let details = '';
                    if (type === 'medicines') {
                      const m = item as MasterMedicineRecord;
                      details = `${m.genericName} · ${m.form} · ${m.strength} · ${m.category}`;
                    } else if (type === 'labs') {
                      const l = item as MasterLabTestRecord;
                      details = `${l.category} · ${l.sampleType} · ${l.turnaroundHours}h TAT`;
                    } else if (type === 'imaging') {
                      const i = item as MasterImagingRecord;
                      details = `${i.modality} · ${i.bodyPart}`;
                    } else {
                      const p = item as MasterProcedureRecord;
                      details = `${p.department} · ${p.durationMinutes} min`;
                    }
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {item.code}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">{item.name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{details}</td>
                        <td className="py-3 px-4 text-xs font-medium">
                          <span className={item.active ? 'text-emerald-700' : 'text-slate-400'}>
                            {item.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => openEditor(item)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {modalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  {editingId ? `Edit ${meta.title}` : `Add ${meta.title}`}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSave} className="p-6 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Record Name</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                {type === 'medicines' && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Generic Name</label>
                        <input type="text" value={fieldA} onChange={(e) => setFieldA(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Form</label>
                        <input type="text" value={fieldB} onChange={(e) => setFieldB(e.target.value)} placeholder="Tablet / Capsule" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Strength</label>
                        <input type="text" value={fieldC} onChange={(e) => setFieldC(e.target.value)} placeholder="500mg" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                        <input type="text" value={fieldD} onChange={(e) => setFieldD(e.target.value)} placeholder="Antibiotic" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                      </div>
                    </div>
                  </>
                )}

                {type === 'labs' && (
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                      <input type="text" value={fieldA} onChange={(e) => setFieldA(e.target.value)} placeholder="Biochemistry" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Sample</label>
                      <input type="text" value={fieldB} onChange={(e) => setFieldB(e.target.value)} placeholder="Serum" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">TAT (hrs)</label>
                      <input type="number" min={0} max={720} value={fieldC} onChange={(e) => setFieldC(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums" />
                    </div>
                  </div>
                )}

                {type === 'imaging' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Modality</label>
                      <input type="text" value={fieldA} onChange={(e) => setFieldA(e.target.value)} placeholder="MRI / CT / X-Ray" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Body Part</label>
                      <input type="text" value={fieldB} onChange={(e) => setFieldB(e.target.value)} placeholder="Chest / Spine" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                  </div>
                )}

                {type === 'procedures' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                      <input type="text" value={fieldA} onChange={(e) => setFieldA(e.target.value)} placeholder="Cardiology" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Duration (min)</label>
                      <input type="number" min={0} max={600} value={fieldB} onChange={(e) => setFieldB(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums" />
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Active (selectable in clinical prescriptions)</span>
                </label>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg">
                    {saving ? 'Saving...' : 'Save Record'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AdminOnlyGuard>
  );
}

// =============================================================================
// 4. Immutable Audit Logs Viewer
// =============================================================================

export function AuditLogsView({ refreshKey }: { refreshKey: number }) {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const list = await fetchAuditLogs('admin', user.uid);
        if (!cancelled) setLogs(list);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [user.uid, refreshKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (roleFilter !== 'all' && l.actorRole !== roleFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.resourceType.toLowerCase().includes(q)
      );
    });
  }, [logs, search, roleFilter]);

  return (
    <AdminOnlyGuard>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-600">
            Append-only trail of registrations, prescriptions, dispatches, master updates, and configuration edits.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, action, resource, or summary..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'admin', 'doctor', 'receptionist'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                    roleFilter === r ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No matching audit entries.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Date</th>
                    <th className="py-2.5 px-4">Actor & Role</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Resource</th>
                    <th className="py-2.5 px-5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {log.eventDate}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-medium text-slate-900">{log.actorName}</span>
                        <span className="text-xs text-slate-400 capitalize"> · {log.actorRole}</span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {log.resourceType}
                      </td>
                      <td className="py-2.5 px-5 text-slate-600">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminOnlyGuard>
  );
}
