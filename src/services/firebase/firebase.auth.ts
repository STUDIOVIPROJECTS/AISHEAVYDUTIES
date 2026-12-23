import { getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { firebaseApp } from './firebase.app';

export const auth = getAuth(firebaseApp);

if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn('Could not enable persistent Firebase Auth session:', err);
  });
}

const googleProvider = new GoogleAuthProvider();
const PROVISIONING_APP_NAME = 'staff-provisioning';

function getProvisioningAuth() {
  const existing = getApps().find((app) => app.name === PROVISIONING_APP_NAME);
  if (existing) {
    return getAuth(existing);
  }
  const secondaryApp = initializeApp(firebaseApp.options, PROVISIONING_APP_NAME);
  return initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
}

export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  if (typeof window !== 'undefined') {
    await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  if (typeof window !== 'undefined') {
    await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  }
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  await result.user.getIdToken(true).catch(() => undefined);
  return result.user;
}

export interface StaffAuthProvisionResult {
  status: 'created' | 'already-exists' | 'provider-disabled' | 'failed';
  uid?: string;
  verificationSent: boolean;
  message: string;
}

/**
 * Provisions a Firebase Email/Password account using an isolated secondary app
 * so the Admin's active session is never signed out or overwritten.
 */
export async function provisionStaffAuthAccount(
  email: string,
  password: string,
  displayName: string
): Promise<StaffAuthProvisionResult> {
  const secondaryAuth = getProvisioningAuth();
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim(),
      password
    );
    if (displayName.trim()) {
      await updateProfile(cred.user, {
        displayName: displayName.trim().slice(0, 120),
      }).catch(() => undefined);
    }
    return {
      status: 'created',
      uid: cred.user.uid,
      verificationSent: false,
      message: `Login account created for ${email.trim()}. They can sign in on any browser right away with their email and password.`,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      return {
        status: 'already-exists',
        verificationSent: false,
        message: `A login account already exists for ${email.trim()}. They can sign in with their password or use Forgot Password.`,
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        status: 'provider-disabled',
        verificationSent: false,
        message:
          'Enable Email/Password in Firebase Console → Authentication → Sign-in method to allow staff logins on new browsers.',
      };
    }
    return {
      status: 'failed',
      verificationSent: false,
      message:
        err instanceof Error
          ? err.message
          : 'Could not provision Firebase login account for this staff member.',
    };
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

export async function sendStaffPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    const err = new Error('No email/password session is currently signed in.');
    (err as { code?: string }).code = 'auth/no-current-user';
    throw err;
  }
  const hasPasswordProvider = currentUser.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (!hasPasswordProvider) {
    const err = new Error(
      'This session uses Google Sign-In. Change your password in your Google Account settings, or send a reset link to your email.'
    );
    (err as { code?: string }).code = 'auth/no-password-provider';
    throw err;
  }
  const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
  await reauthenticateWithCredential(currentUser, credential);
  await updatePassword(currentUser, newPassword);
  await currentUser.getIdToken(true).catch(() => undefined);
}

export async function resendCurrentUserVerification(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No active sign-in session to verify.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true);
  }
  return auth.currentUser;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export type { User };
