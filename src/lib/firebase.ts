import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  linkWithCredential,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const STAFF_LOGIN_DOMAIN = 'login.clinicscript.local';

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function normalizeLoginId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidLoginId(loginId: string): boolean {
  const normalized = normalizeLoginId(loginId);
  return normalized.length >= 3 && normalized.length <= 40 && /^[a-z0-9._-]+$/.test(normalized);
}

export function toAuthIdentifier(userIdOrEmail: string): string {
  const cleaned = userIdOrEmail.trim().toLowerCase();
  if (cleaned.includes('@')) {
    return cleaned;
  }
  return `${cleaned}@${STAFF_LOGIN_DOMAIN}`;
}

export function isRealEmailAddress(value: string): boolean {
  const cleaned = value.trim().toLowerCase();
  if (!cleaned || !cleaned.includes('@')) return false;
  if (cleaned.endsWith(`@${STAFF_LOGIN_DOMAIN}`)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

export class StaffAuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'StaffAuthError';
    this.code = code;
  }
}

function mapAuthError(err: unknown, fallback: string): StaffAuthError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return new StaffAuthError(
        code,
        'Password sign-in is not enabled yet in your Firebase project. Enable the Email/Password sign-in provider in Firebase Console Authentication settings to activate User ID & Password logins.',
      );
    case 'auth/email-already-in-use':
      return new StaffAuthError(
        code,
        'This Login User ID is already registered. Choose a different User ID.',
      );
    case 'auth/weak-password':
      return new StaffAuthError(code, 'Password must be at least 6 characters long.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return new StaffAuthError(code, 'Invalid User ID or password.');
    case 'auth/too-many-requests':
      return new StaffAuthError(code, 'Too many failed attempts. Please wait a moment and try again.');
    case 'auth/user-disabled':
      return new StaffAuthError(code, 'This login account has been disabled.');
    case 'auth/invalid-email':
      return new StaffAuthError(
        code,
        'User ID may only contain letters, numbers, dots (.), underscores (_), or hyphens (-).',
      );
    case 'auth/requires-recent-login':
      return new StaffAuthError(
        code,
        'For security, please sign out and sign back in, then try again.',
      );
    case 'auth/provider-already-linked':
      return new StaffAuthError(
        code,
        'A password is already linked to this account. Use Change Password to update it.',
      );
    default:
      return new StaffAuthError(
        code || 'auth/unknown',
        err instanceof Error ? err.message : fallback,
      );
  }
}

let cachedSecondaryAuth: Auth | null = null;

async function getSecondaryAuth(): Promise<Auth> {
  if (!cachedSecondaryAuth) {
    const existing = getApps().find((a) => a.name === 'staffProvisioner');
    const secondaryApp = existing || initializeApp(firebaseConfig, 'staffProvisioner');
    cachedSecondaryAuth = getAuth(secondaryApp);
    await setPersistence(cachedSecondaryAuth, inMemoryPersistence);
  }
  return cachedSecondaryAuth;
}

/**
 * Creates a Firebase Auth credential for a staff member using an isolated secondary
 * Firebase app instance so the active Administrator session is never interrupted.
 */
export async function provisionStaffPasswordAccount(
  loginId: string,
  password: string,
): Promise<string> {
  const normalized = normalizeLoginId(loginId);
  if (!isValidLoginId(normalized)) {
    throw new StaffAuthError(
      'auth/invalid-login-id',
      'User ID must be 3–40 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
    );
  }
  if (password.length < 6) {
    throw new StaffAuthError('auth/weak-password', 'Password must be at least 6 characters long.');
  }

  const secondaryAuth = await getSecondaryAuth();
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      toAuthIdentifier(normalized),
      password,
    );
    return cred.user.uid;
  } catch (err) {
    throw mapAuthError(err, 'Failed to create User ID & Password credentials.');
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

export async function signInWithUserIdPassword(
  userIdOrEmail: string,
  password: string,
): Promise<void> {
  const cleaned = userIdOrEmail.trim();
  if (!cleaned || !password) {
    throw new StaffAuthError('auth/missing-credentials', 'Please enter both User ID and password.');
  }
  try {
    await signInWithEmailAndPassword(auth, toAuthIdentifier(cleaned), password);
  } catch (err) {
    throw mapAuthError(err, 'Unable to sign in with User ID and password.');
  }
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new StaffAuthError('auth/no-user', 'No password-authenticated user is currently signed in.');
  }
  if (newPassword.length < 6) {
    throw new StaffAuthError('auth/weak-password', 'New password must be at least 6 characters long.');
  }
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, newPassword);
  } catch (err) {
    throw mapAuthError(err, 'Unable to update password. Please verify your current password.');
  }
}

/**
 * Allows an Administrator to update a staff member's password while preserving the
 * exact same User ID & UID when the current password is known, using an isolated
 * secondary auth instance so the Admin's active session is never disturbed.
 */
export async function adminChangeStaffPasswordWithCurrent(
  loginIdOrEmail: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const cleaned = loginIdOrEmail.trim();
  if (!cleaned) {
    throw new StaffAuthError('auth/invalid-login-id', 'Staff Login User ID is required.');
  }
  if (!currentPassword) {
    throw new StaffAuthError('auth/missing-credentials', 'Enter the staff member’s current password.');
  }
  if (newPassword.length < 6) {
    throw new StaffAuthError('auth/weak-password', 'New password must be at least 6 characters long.');
  }

  const secondaryAuth = await getSecondaryAuth();
  try {
    const cred = await signInWithEmailAndPassword(
      secondaryAuth,
      toAuthIdentifier(cleaned),
      currentPassword,
    );
    await updatePassword(cred.user, newPassword);
  } catch (err) {
    const mapped = mapAuthError(err, 'Unable to update staff password.');
    if (
      mapped.code === 'auth/invalid-credential' ||
      mapped.code === 'auth/wrong-password' ||
      mapped.code === 'auth/user-not-found'
    ) {
      throw new StaffAuthError(
        mapped.code,
        'The current password entered for this staff account is incorrect. Use "Issue New Login & Password" if the old password was forgotten.',
      );
    }
    throw mapped;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

/**
 * Sends a Firebase password reset email for real email-based accounts.
 */
export async function sendUserPasswordResetEmail(email: string): Promise<void> {
  const cleaned = email.trim().toLowerCase();
  if (!isRealEmailAddress(cleaned)) {
    throw new StaffAuthError(
      'auth/invalid-email',
      'Enter a valid real email address to receive a password reset link.',
    );
  }
  try {
    await sendPasswordResetEmail(auth, cleaned);
  } catch (err) {
    throw mapAuthError(err, 'Unable to send password reset email.');
  }
}

/**
 * Links an Email/Password login to the currently signed-in Google account so the
 * user (e.g., Clinic Administrator) can also sign in with a password and change it anytime.
 */
export async function linkPasswordToCurrentUser(newPassword: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new StaffAuthError('auth/no-user', 'No email-associated account is currently signed in.');
  }
  if (newPassword.length < 6) {
    throw new StaffAuthError('auth/weak-password', 'Password must be at least 6 characters long.');
  }
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, newPassword);
    await linkWithCredential(currentUser, credential);
  } catch (err) {
    throw mapAuthError(err, 'Unable to set a password for this account.');
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
