import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import {
  auth,
  FIREBASE_PROJECT_ID,
  googleProvider,
  isRealEmailAddress,
  sendUserPasswordResetEmail,
  signInWithUserIdPassword,
  STAFF_LOGIN_DOMAIN,
  StaffAuthError,
} from '../lib/firebase';
import {
  DEFAULT_CLINIC_SETTINGS,
  ensureBootstrappedAdminProfile,
  fetchClinicSettings,
  fetchPatientById,
  fetchStaffRoles,
  resolveUserAccess,
} from '../lib/clinicService';
import {
  ensureDefaultClinicOrganization,
  fetchCustomRoles,
  fetchOrganizations,
} from '../lib/platformService';
import {
  DEFAULT_CLINIC_ORG_ID,
  getStaffRolesList,
  isAdminRole,
  isPatientRole,
} from '../lib/rbac';
import type {
  ClinicSettingsRecord,
  CustomRoleRecord,
  OrganizationRecord,
  PatientRecord,
  StaffRoleRecord,
  UserRole,
} from '../types/clinic';

export interface AuthContextValue {
  user: User;
  actualRole: UserRole;
  effectiveRole: UserRole;
  availableRoles: UserRole[];
  effectiveDoctorId: string;
  effectiveDoctorName: string;
  staffProfile: StaffRoleRecord | null;
  linkedPatient: PatientRecord | null;
  allDoctors: StaffRoleRecord[];
  organizations: OrganizationRecord[];
  activeOrganizationId: string;
  activeOrganization: OrganizationRecord | null;
  customRoles: CustomRoleRecord[];
  clinicSettings: ClinicSettingsRecord;
  isPasswordUser: boolean;
  setWorkspaceRole: (role: UserRole, doctorId?: string) => void;
  setActiveOrganizationId: (orgId: string) => void;
  refreshSettings: () => Promise<void>;
  refreshStaffDirectory: () => Promise<void>;
  refreshOrganizations: () => Promise<void>;
  refreshCustomRoles: () => Promise<void>;
  handleSignOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthGate');
  return ctx;
}

function formatUserIdentifier(user: User, staffProfile: StaffRoleRecord | null): string {
  if (staffProfile?.loginId) return staffProfile.loginId;
  const email = user.email || '';
  if (email.endsWith(`@${STAFF_LOGIN_DOMAIN}`)) {
    return email.slice(0, -(STAFF_LOGIN_DOMAIN.length + 1));
  }
  return email || user.uid;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [actualRole, setActualRole] = useState<UserRole | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<UserRole>('admin');
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [staffProfile, setStaffProfile] = useState<StaffRoleRecord | null>(null);
  const [linkedPatient, setLinkedPatient] = useState<PatientRecord | null>(null);
  const [allDoctors, setAllDoctors] = useState<StaffRoleRecord[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [activeOrganizationId, setActiveOrganizationIdState] = useState<string>(DEFAULT_CLINIC_ORG_ID);
  const [customRoles, setCustomRoles] = useState<CustomRoleRecord[]>([]);
  const [clinicSettings, setClinicSettings] = useState<ClinicSettingsRecord>({
    id: 'general',
    ...DEFAULT_CLINIC_SETTINGS,
    updatedBy: '',
  });
  const [loadingRole, setLoadingRole] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signInErrorCode, setSignInErrorCode] = useState<string | null>(null);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [signingInPassword, setSigningInPassword] = useState(false);

  // User ID + Password form state
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password state
  const [showForgotForm, setShowForgotForm] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [sendingReset, setSendingReset] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const loadDirectoryAndSettings = useCallback(
    async (
      role: UserRole,
      firebaseUser: User,
      profile: StaffRoleRecord | null,
    ) => {
      if (isPatientRole(role)) {
        const [settings, pat] = await Promise.all([
          fetchClinicSettings().catch(() => ({
            id: 'general',
            ...DEFAULT_CLINIC_SETTINGS,
            updatedBy: '',
          })),
          profile?.patientId ? fetchPatientById(profile.patientId).catch(() => null) : Promise.resolve(null),
        ]);
        setClinicSettings(settings);
        setLinkedPatient(pat);
        setAllDoctors([]);
        setOrganizations([]);
        setCustomRoles([]);
        return;
      }

      setLinkedPatient(null);
      const [settings, roles, orgsResult, customRolesResult] = await Promise.all([
        fetchClinicSettings(),
        fetchStaffRoles(role),
        fetchOrganizations(role).catch(() => [] as OrganizationRecord[]),
        fetchCustomRoles(role).catch(() => [] as CustomRoleRecord[]),
      ]);

      setClinicSettings(settings);
      let resolvedOrgs = orgsResult;
      if (isAdminRole(role) && !resolvedOrgs.some((o) => o.id === DEFAULT_CLINIC_ORG_ID)) {
        try {
          const defaultOrg = await ensureDefaultClinicOrganization(
            {
              uid: firebaseUser.uid,
              name: profile?.displayName || firebaseUser.displayName || 'Administrator',
              role,
            },
            settings,
          );
          resolvedOrgs = [defaultOrg, ...resolvedOrgs];
        } catch {
          // Non-fatal if rules are pending deployment
        }
      }

      // Filter orgs for non-admin staff if explicitly scoped
      const scopedOrgs =
        isAdminRole(role) || !profile?.organizationIds?.length
          ? resolvedOrgs
          : resolvedOrgs.filter((o) => profile.organizationIds?.includes(o.id));
      setOrganizations(scopedOrgs.length > 0 ? scopedOrgs : resolvedOrgs);
      setActiveOrganizationIdState(
        profile?.organizationId || scopedOrgs[0]?.id || resolvedOrgs[0]?.id || DEFAULT_CLINIC_ORG_ID,
      );
      setCustomRoles(customRolesResult);

      const doctors = roles.filter(
        (r) => r.active && (r.role === 'doctor' || (r.roles || []).includes('doctor')),
      );
      setAllDoctors(doctors);
      setSelectedDoctorId((prev) => {
        if (prev && doctors.some((d) => d.uid === prev)) return prev;
        return doctors[0]?.uid || '';
      });
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setSignInError(null);
      setSignInErrorCode(null);
      if (!firebaseUser) {
        setActualRole(null);
        setStaffProfile(null);
        setLinkedPatient(null);
        setAuthReady(true);
        return;
      }

      setLoadingRole(true);
      try {
        const access = await resolveUserAccess(firebaseUser);
        if (access.isBootstrappedAdmin && !access.staffProfile) {
          const createdProfile = await ensureBootstrappedAdminProfile(firebaseUser);
          setStaffProfile(createdProfile);
          setActualRole('admin');
          setEffectiveRole('admin');
          await loadDirectoryAndSettings('admin', firebaseUser, createdProfile);
        } else if (access.actualRole) {
          setStaffProfile(access.staffProfile);
          setActualRole(access.actualRole);
          setEffectiveRole(access.actualRole);
          await loadDirectoryAndSettings(access.actualRole, firebaseUser, access.staffProfile);
        } else {
          setStaffProfile(access.staffProfile);
          setActualRole(null);
        }
      } catch (err) {
        setSignInError(err instanceof Error ? err.message : 'Unable to verify staff role.');
      } finally {
        setLoadingRole(false);
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, [loadDirectoryAndSettings]);

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningInPassword(true);
    setSignInError(null);
    setSignInErrorCode(null);
    try {
      await signInWithUserIdPassword(loginId, password);
      setPassword('');
    } catch (err) {
      if (err instanceof StaffAuthError) {
        setSignInError(err.message);
        setSignInErrorCode(err.code);
      } else {
        setSignInError(err instanceof Error ? err.message : 'Sign-in failed.');
      }
    } finally {
      setSigningInPassword(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetNotice(null);
    const cleaned = resetIdentifier.trim();
    if (!cleaned) {
      setResetError('Enter your email address or staff User ID.');
      return;
    }
    if (!isRealEmailAddress(cleaned)) {
      setResetNotice(
        `Clinic User IDs (like "${cleaned}") do not have an email inbox. Ask your Clinic Administrator to open User Management → Reset Password to issue your new login credentials right away.`,
      );
      return;
    }
    setSendingReset(true);
    try {
      await sendUserPasswordResetEmail(cleaned);
      setResetNotice(
        `If an email/password account exists for ${cleaned.toLowerCase()}, a password reset link has been sent to that inbox.`,
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSigningInGoogle(true);
    setSignInError(null);
    setSignInErrorCode(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled or failed.';
      setSignInError(msg);
    } finally {
      setSigningInGoogle(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const availableRoles: UserRole[] = actualRole
    ? Array.from(new Set([actualRole, ...getStaffRolesList(staffProfile)]))
    : [];

  const setWorkspaceRole = useCallback(
    (role: UserRole, doctorId?: string) => {
      if (!actualRole) return;
      // Verified admins may switch to any role perspective; multi-role users may switch among their own assigned roles
      const assigned = getStaffRolesList(staffProfile);
      if (!isAdminRole(actualRole) && !assigned.includes(role) && actualRole !== role) {
        return;
      }
      setEffectiveRole(role);
      if (doctorId) {
        setSelectedDoctorId(doctorId);
      }
    },
    [actualRole, staffProfile],
  );

  const setActiveOrganizationId = useCallback(
    (orgId: string) => {
      if (!actualRole) return;
      if (
        isAdminRole(actualRole) ||
        organizations.some((o) => o.id === orgId)
      ) {
        setActiveOrganizationIdState(orgId);
      }
    },
    [actualRole, organizations],
  );

  const refreshSettings = useCallback(async () => {
    const settings = await fetchClinicSettings();
    setClinicSettings(settings);
  }, []);

  const refreshStaffDirectory = useCallback(async () => {
    if (!actualRole || isPatientRole(actualRole)) return;
    const roles = await fetchStaffRoles(actualRole);
    const doctors = roles.filter(
      (r) => r.active && (r.role === 'doctor' || (r.roles || []).includes('doctor')),
    );
    setAllDoctors(doctors);
    setSelectedDoctorId((prev) => {
      if (prev && doctors.some((d) => d.uid === prev)) return prev;
      return doctors[0]?.uid || '';
    });
  }, [actualRole]);

  const refreshOrganizations = useCallback(async () => {
    if (!actualRole || isPatientRole(actualRole)) return;
    const orgs = await fetchOrganizations(actualRole).catch(() => [] as OrganizationRecord[]);
    setOrganizations(orgs);
  }, [actualRole]);

  const refreshCustomRoles = useCallback(async () => {
    if (!actualRole || isPatientRole(actualRole)) return;
    const list = await fetchCustomRoles(actualRole).catch(() => [] as CustomRoleRecord[]);
    setCustomRoles(list);
  }, [actualRole]);

  if (!authReady || loadingRole) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="h-5 w-40 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
          <p className="text-xs text-slate-500 pt-2">Verifying clinic credentials and role permissions...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
        <div className="lg:w-1/2 bg-slate-900 text-white p-8 lg:p-16 flex flex-col justify-between">
          <div>
            <div className="text-lg font-semibold tracking-tight font-display">
              Clinic Script Studio
            </div>
            <h1 className="mt-12 text-3xl lg:text-4xl font-semibold tracking-tight leading-tight max-w-lg">
              Role-based clinical operations, patient registry, and audit-ready reporting.
            </h1>
            <p className="mt-4 text-sm text-slate-300 leading-relaxed max-w-md">
              Every dashboard metric, prescription workflow, and export is scoped to verified staff permissions and isolated at the database level.
            </p>
          </div>
          <div className="mt-12 pt-8 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
            <div>
              <div className="font-semibold text-white">Administrator</div>
              <p className="mt-1 text-slate-400">Aggregate KPIs, master catalogs, user roles, audit logs, and full analytics.</p>
            </div>
            <div>
              <div className="font-semibold text-white">Doctor</div>
              <p className="mt-1 text-slate-400">Scoped patients, prescription drafting, clinical history, and follow-ups.</p>
            </div>
            <div>
              <div className="font-semibold text-white">Receptionist</div>
              <p className="mt-1 text-slate-400">Patient registration, UHID search, and authorized prescription dispatch.</p>
            </div>
          </div>
        </div>

        <div className="lg:w-1/2 flex items-center justify-center p-8 lg:p-16">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
            <div className="flex items-center gap-2.5 text-teal-700 mb-3">
              <ShieldCheck className="w-5 h-5 shrink-0" />
              <span className="text-xs font-medium text-slate-600">Staff Access</span>
            </div>
            <h2 className="text-2xl font-semibold text-slate-900">Sign in to your workspace</h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Use the User ID &amp; Password set by your clinic administrator, or optionally sign in with Google.
            </p>

            {signInError && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{signInError}</span>
                </div>
                {signInErrorCode === 'auth/operation-not-allowed' && (
                  <p className="pl-6 text-[11px] text-red-800">
                    Open{' '}
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-medium"
                    >
                      Firebase Authentication Sign-in Methods
                    </a>{' '}
                    and turn on <strong>Email/Password</strong>.
                  </p>
                )}
              </div>
            )}

            {showForgotForm ? (
              <form onSubmit={handleForgotPasswordSubmit} className="mt-5 space-y-4">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
                  Enter your <strong>email address</strong> to receive a password reset link, or enter your <strong>User ID</strong> for recovery steps.
                </div>
                <div>
                  <label htmlFor="reset-identifier" className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address or User ID
                  </label>
                  <input
                    id="reset-identifier"
                    type="text"
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder="e.g. admin@clinic.org or dr.sharma"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
                {resetError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}
                {resetNotice && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
                    {resetNotice}
                  </div>
                )}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotForm(false);
                      setResetError(null);
                      setResetNotice(null);
                    }}
                    className="px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={sendingReset}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {sendingReset ? 'Sending...' : 'Reset Password'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handlePasswordSignIn} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="staff-login-id" className="block text-xs font-medium text-slate-700 mb-1">
                    User ID or Email
                  </label>
                  <input
                    id="staff-login-id"
                    type="text"
                    required
                    autoComplete="username"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="e.g. dr.sharma or rec01"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="staff-password" className="block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(loginId);
                        setResetError(null);
                        setResetNotice(null);
                        setShowForgotForm(true);
                      }}
                      className="text-xs font-medium text-teal-700 hover:text-teal-900"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="staff-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3 pr-10 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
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

                <button
                  type="submit"
                  disabled={signingInPassword || signingInGoogle}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4" />
                  {signingInPassword ? 'Signing in...' : 'Sign in with User ID'}
                </button>
              </form>
            )}

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-2.5 bg-white text-slate-400">or optional Google login</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingInGoogle || signingInPassword}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              {signingInGoogle ? 'Signing in...' : 'Continue with Google'}
            </button>

            <p className="mt-5 text-xs text-slate-500 leading-relaxed">
              Email authentication is optional. Clinical prescriptions are strictly isolated from front-desk roles, and all activity is logged to the clinic audit trail.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!actualRole) {
    const identifier = formatUserIdentifier(user, staffProfile);
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-2.5 text-amber-700 mb-3">
            <Lock className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-semibold text-slate-900">Role Authorization Pending</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your account (<span className="font-medium text-slate-900">{identifier}</span>) is signed in, but an Administrator has not assigned an active clinic role yet (or your account has been deactivated).
          </p>
          <p className="mt-3 text-xs text-slate-500 leading-relaxed">
            Ask your Clinic Administrator to assign or reactivate your account (<span className="font-mono text-slate-700">{user.uid}</span>) in User Management.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const isActingAsDoctor = actualRole === 'doctor' || effectiveRole === 'doctor';
  const effectiveDoctorId = isActingAsDoctor
    ? user.uid
    : selectedDoctorId || allDoctors[0]?.uid || user.uid;

  const effectiveDoctorName = isActingAsDoctor
    ? staffProfile?.displayName || user.displayName || 'Physician'
    : allDoctors.find((d) => d.uid === effectiveDoctorId)?.displayName ||
      staffProfile?.displayName ||
      'Assigned Physician';

  const isPasswordUser = user.providerData.some((p) => p.providerId === 'password');
  const activeOrganization =
    organizations.find((o) => o.id === activeOrganizationId) || organizations[0] || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        actualRole,
        effectiveRole,
        availableRoles,
        effectiveDoctorId,
        effectiveDoctorName,
        staffProfile,
        linkedPatient,
        allDoctors,
        organizations,
        activeOrganizationId,
        activeOrganization,
        customRoles,
        clinicSettings,
        isPasswordUser,
        setWorkspaceRole,
        setActiveOrganizationId,
        refreshSettings,
        refreshStaffDirectory,
        refreshOrganizations,
        refreshCustomRoles,
        handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
