import { getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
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
  if (result.user.emailVerified) {
    await result.user.getIdToken(true).catch(() => undefined);
  }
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
    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return {
      status: 'created',
      uid: cred.user.uid,
      verificationSent,
      message: verificationSent
        ? `Login account created and verification email sent to ${email.trim()}.`
        : `Login account created for ${email.trim()}, but the verification email could not be sent automatically.`,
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
