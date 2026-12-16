import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  Printer,
  Receipt,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Stethoscope,
  Users,
  UserSquare2,
  X,
} from 'lucide-react';
import { useAuth } from './AuthGate';
import {
  ASSIGNABLE_ROLES,
  getAllowedNavForRole,
  getRoleLabel,
  isAdminRole,
} from '../lib/rbac';
import {
  changeCurrentUserPassword,
  isRealEmailAddress,
  linkPasswordToCurrentUser,
  sendUserPasswordResetEmail,
} from '../lib/firebase';
import type { NavSection, UserRole } from '../types/clinic';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Workspace' | 'Diagnostics' | 'Masters' | 'Administration';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'patient-portal', label: 'My Health Portal', icon: UserSquare2, group: 'Workspace' },
  { id: 'appointments', label: 'Appointments', icon: CalendarDays, group: 'Workspace' },
  { id: 'patients', label: 'Patients', icon: UserSquare2, group: 'Workspace' },
  { id: 'prescriptions', label: 'Prescriptions', icon: ClipboardList, group: 'Workspace' },
  { id: 'dispatches', label: 'Dispatch Queue', icon: Send, group: 'Workspace' },
  { id: 'bills', label: 'Bills & Invoices', icon: Receipt, group: 'Workspace' },
  { id: 'reports', label: 'Reports', icon: BarChart3, group: 'Workspace' },

  { id: 'investigation-orders', label: 'Investigation Orders', icon: FlaskConical, group: 'Diagnostics' },
  { id: 'lab-requests', label: 'Laboratory Portal', icon: FlaskConical, group: 'Diagnostics' },
  { id: 'imaging-requests', label: 'Imaging Requests', icon: ScanLine, group: 'Diagnostics' },

  { id: 'master-medicines', label: 'Medicine Master', icon: Pill, group: 'Masters' },
  { id: 'master-labs', label: 'Laboratory Master', icon: FlaskConical, group: 'Masters' },
  { id: 'master-imaging', label: 'Imaging Master', icon: ScanLine, group: 'Masters' },
  { id: 'master-procedures', label: 'Procedure Master', icon: Stethoscope, group: 'Masters' },

  { id: 'organizations', label: 'Organisations', icon: Building2, group: 'Administration' },
  { id: 'roles-permissions', label: 'Roles & Permissions', icon: ShieldCheck, group: 'Administration' },
  { id: 'users', label: 'User Management', icon: Users, group: 'Administration' },
  { id: 'clinic-settings', label: 'Clinic Settings', icon: Building2, group: 'Administration' },
  { id: 'print-formats', label: 'Print & Bill Formats', icon: Printer, group: 'Administration' },
  { id: 'communication-settings', label: 'Communication', icon: MessageSquare, group: 'Administration' },
  { id: 'audit-logs', label: 'Audit Logs', icon: Shield, group: 'Administration' },
];

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Overview Dashboard',
  'patient-portal': 'Patient Health Portal',
  appointments: 'Appointments',
  patients: 'Patient Management',
  prescriptions: 'Prescription History',
  'investigation-orders': 'Investigation Orders',
  'lab-requests': 'Laboratory Management System',
  'imaging-requests': 'Imaging & Radiology Requests',
  dispatches: 'Authorized Prescription Dispatch',
  bills: 'Bills & Invoices',
  reports: 'Reports & Analytics',
  organizations: 'Organisations & Diagnostic Centres',
  'roles-permissions': 'Roles & Permission Matrix',
  users: 'User Management',
  'clinic-settings': 'Clinic Settings',
  'communication-settings': 'Communication Settings',
  'print-formats': 'Print & Bill Formats',
  'master-medicines': 'Medicine Master',
  'master-labs': 'Laboratory Master',
  'master-imaging': 'Imaging Master',
  'master-procedures': 'Procedure Master',
  'audit-logs': 'Audit Logs',
};

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onOpenCommandPalette?: () => void;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
  children: React.ReactNode;
}

export function Layout({
  activeSection,
  onNavigate,
  onOpenCommandPalette,
  primaryAction,
  children,
}: LayoutProps) {
  const {
    user,
    actualRole,
    effectiveRole,
    effectiveDoctorId,
    availableRoles,
    allDoctors,
    clinicSettings,
    staffProfile,
    organizations,
    activeOrganizationId,
    customRoles,
    isPasswordUser,
    setWorkspaceRole,
    setActiveOrganizationId,
    handleSignOut,
  } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('clinic_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [hasLinkedPassword, setHasLinkedPassword] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem('clinic_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarCollapsed]);

  const canChangeExistingPassword = isPasswordUser || hasLinkedPassword;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPw.length < 6) {
      setPwError('New password must be at least 6 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      if (canChangeExistingPassword) {
        await changeCurrentUserPassword(currentPw, newPw);
        setPwSuccess('Password updated successfully.');
      } else {
        await linkPasswordToCurrentUser(newPw);
        setHasLinkedPassword(true);
        setPwSuccess(
          `App password created for ${user.email}. You can now sign in with your email & password or Google.`,
        );
      }
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwSaving(false);
    }
  };

  const handleSendOwnResetEmail = async () => {
    if (!user.email || !isRealEmailAddress(user.email)) return;
    setPwError(null);
    setPwSuccess(null);
    setPwSaving(true);
    try {
      await sendUserPasswordResetEmail(user.email);
      setPwSuccess(`Password reset email sent to ${user.email}.`);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setPwSaving(false);
    }
  };

  const allowedNavIds = getAllowedNavForRole(
    effectiveRole,
    customRoles,
    staffProfile?.customRoleIds,
  );
  const visibleNav = NAV_ITEMS.filter((item) => allowedNavIds.includes(item.id));
  const groups: Array<'Workspace' | 'Diagnostics' | 'Masters' | 'Administration'> = [
    'Workspace',
    'Diagnostics',
    'Masters',
    'Administration',
  ];

  const handleSelectNav = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const handleRoleSwitch = (nextRole: UserRole) => {
    setWorkspaceRole(nextRole);
    const nextAllowed = getAllowedNavForRole(nextRole, customRoles, staffProfile?.customRoleIds);
    if (nextRole === 'patient') {
      onNavigate('patient-portal');
    } else if (!nextAllowed.includes(activeSection)) {
      onNavigate('dashboard');
    }
  };

  const accessibleOrgs = isAdminRole(actualRole)
    ? organizations.filter((o) => o.active)
    : organizations.filter(
        (o) =>
          o.active &&
          (staffProfile?.organizationIds?.includes(o.id) ||
            staffProfile?.organizationId === o.id),
      );

  const renderSidebarContent = (collapsed = false) => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      <div
        className={`h-14 flex items-center border-b border-slate-200 shrink-0 ${
          collapsed ? 'px-2 justify-center' : 'px-4 justify-between gap-2'
        }`}
      >
        {!collapsed && (
          <button
            type="button"
            onClick={() => handleSelectNav('dashboard')}
            className="text-base font-semibold tracking-tight text-slate-900 font-display whitespace-nowrap truncate hover:text-teal-800 transition-colors"
          >
            {clinicSettings.clinicName || 'Clinic Script Studio'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav
        className={`flex-1 overflow-y-auto py-4 space-y-5 ${collapsed ? 'px-2' : 'px-3'}`}
        aria-label="Main navigation"
      >
        {groups.map((groupName) => {
          const items = visibleNav.filter((item) => item.group === groupName);
          if (items.length === 0) return null;
          return (
            <div key={groupName}>
              {!collapsed && (
                <div className="px-3 mb-1.5 text-xs font-medium text-slate-400">
                  {groupName}
                </div>
              )}
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      title={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={`relative w-full flex items-center ${
                        collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } py-2 text-sm rounded-lg transition-colors whitespace-nowrap ${
                        active
                          ? 'text-teal-900 font-medium'
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={collapsed ? 'sidebar-active-collapsed' : 'sidebar-active-pill'}
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                          className="absolute inset-0 bg-teal-50 border border-teal-200/70 rounded-lg"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        className={`relative z-10 w-4 h-4 shrink-0 transition-colors ${
                          active ? 'text-teal-700' : 'text-slate-400'
                        }`}
                      />
                      {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Active Organisation Context Selector */}
      {accessibleOrgs.length > 0 && !collapsed && (
        <div className="px-4 py-2.5 border-t border-slate-200 bg-white space-y-1">
          <div className="text-[11px] font-medium text-slate-400">Active Centre</div>
          {accessibleOrgs.length > 1 ? (
            <select
              aria-label="Active organisation"
              value={activeOrganizationId}
              onChange={(e) => setActiveOrganizationId(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5 text-slate-800"
            >
              {accessibleOrgs.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.orgCode})
                </option>
              ))}
            </select>
          ) : (
            <div className="text-xs font-medium text-slate-700 truncate">
              {accessibleOrgs[0].name}
            </div>
          )}
        </div>
      )}

      {/* Role Perspective Switcher (Admins across all 14 profiles; multi-role users across assigned roles) */}
      {(isAdminRole(actualRole) || availableRoles.length > 1) && !collapsed && (
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            {isAdminRole(actualRole) ? 'Role View (All Profiles)' : 'Switch Assigned Role'}
          </div>
          {isAdminRole(actualRole) ? (
            <select
              aria-label="Role perspective view"
              value={effectiveRole}
              onChange={(e) => handleRoleSwitch(e.target.value as UserRole)}
              className="w-full text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-800 font-medium"
            >
              <option value="admin">Super Admin (Legacy Admin)</option>
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r)}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Switch active role"
              value={effectiveRole}
              onChange={(e) => handleRoleSwitch(e.target.value as UserRole)}
              className="w-full text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-800 font-medium"
            >
              {availableRoles.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r)}
                </option>
              ))}
            </select>
          )}
          {effectiveRole === 'doctor' && allDoctors.length > 0 && isAdminRole(actualRole) && (
            <div>
              <label htmlFor="doctor-scope-select" className="sr-only">
                Active Doctor Scope
              </label>
              <select
                id="doctor-scope-select"
                value={effectiveDoctorId}
                onChange={(e) => setWorkspaceRole('doctor', e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-700"
              >
                {allDoctors.map((doc) => {
                  const deptLabel = doc.department || doc.specialization;
                  return (
                    <option key={doc.uid} value={doc.uid}>
                      {doc.displayName}
                      {deptLabel ? ` (${deptLabel})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>
      )}

      <div
        className={`border-t border-slate-200 flex items-center shrink-0 ${
          collapsed ? 'flex-col gap-1.5 py-3 px-2' : 'px-4 py-3 justify-between gap-2'
        }`}
      >
        {!collapsed && (
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">
              {staffProfile?.displayName || user.displayName || 'Staff Member'}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {getRoleLabel(effectiveRole)}
              {staffProfile?.loginId ? ` · ${staffProfile.loginId}` : ''}
            </div>
          </div>
        )}
        <div className={`flex items-center gap-1 shrink-0 ${collapsed ? 'flex-col' : ''}`}>
          <button
            type="button"
            onClick={() => {
              setPwError(null);
              setPwSuccess(null);
              setCurrentPw('');
              setNewPw('');
              setConfirmPw('');
              setPwModalOpen(true);
            }}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            title={canChangeExistingPassword ? 'Change or reset password' : 'Password & reset options'}
            aria-label={canChangeExistingPassword ? 'Change or reset password' : 'Password & reset options'}
          >
            <KeyRound className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl"
            >
              {renderSidebarContent(false)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() =>
                  handleSelectNav(effectiveRole === 'patient' ? 'patient-portal' : 'dashboard')
                }
                className="text-slate-400 hover:text-slate-700 hidden sm:inline whitespace-nowrap transition-colors"
              >
                {getRoleLabel(effectiveRole)}
              </button>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate font-display">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title="Quick jump to any patient, page, or action (Ctrl+K)"
              >
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden md:inline">Quick Jump</span>
                <kbd className="hidden sm:inline font-mono text-[10px] text-slate-400 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                  ⌘K
                </kbd>
              </button>
            )}
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                {primaryAction.label}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${effectiveRole}-${activeSection}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {pwModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {canChangeExistingPassword ? 'Change / Reset Password' : 'Password & Account Security'}
              </h2>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-6 space-y-4">
              {!canChangeExistingPassword && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
                  You are signed in via Google (<span className="font-medium text-slate-900">{user.email}</span>). You can set an app password below to also sign in with email &amp; password, or send a reset link to your email.
                </div>
              )}
              {pwError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pwError}</span>
                </div>
              )}
              {pwSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pwSuccess}</span>
                </div>
              )}
              {canChangeExistingPassword && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {canChangeExistingPassword ? 'New Password (min 6 characters)' : 'Set App Password (min 6 characters)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              {user.email && isRealEmailAddress(user.email) && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-slate-500">Forgot your current password?</span>
                  <button
                    type="button"
                    disabled={pwSaving}
                    onClick={() => void handleSendOwnResetEmail()}
                    className="font-medium text-teal-700 hover:text-teal-900 disabled:opacity-50"
                  >
                    Send Reset Email
                  </button>
                </div>
              )}

              {isAdminRole(actualRole) && (
                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-600">Need to reset a staff or patient password?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPwModalOpen(false);
                      if (!isAdminRole(effectiveRole)) {
                        setWorkspaceRole(actualRole);
                      }
                      onNavigate('users');
                    }}
                    className="font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                  >
                    Open User Management
                  </button>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {pwSaving
                    ? 'Saving...'
                    : canChangeExistingPassword
                      ? 'Update Password'
                      : 'Set App Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
