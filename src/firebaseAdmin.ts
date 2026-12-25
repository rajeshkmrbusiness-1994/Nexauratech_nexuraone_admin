import { initializeApp, getApps, getApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  updateProfile,
  updatePassword,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// CRITICAL: Explicitly bind Admin Web & Admin App to the provisioned Firestore Enterprise database ID
export const adminDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const adminAuth = getAuth(app);
export const adminGoogleProvider = new GoogleAuthProvider();
adminGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export const firebaseAdminMeta = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
};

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
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: adminAuth.currentUser?.uid,
      email: adminAuth.currentUser?.email,
      emailVerified: adminAuth.currentUser?.emailVerified,
      isAnonymous: adminAuth.currentUser?.isAnonymous,
      tenantId: adminAuth.currentUser?.tenantId,
      providerInfo:
        adminAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Admin Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInAdminGoogle() {
  return signInWithPopup(adminAuth, adminGoogleProvider);
}

export async function signInAdminEmailPassword(email: string, password: string) {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('Please enter both your email address and password.');
  }
  try {
    return await signInWithEmailAndPassword(adminAuth, cleanEmail, password);
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      throw new Error('Invalid email or password. If you usually use Google Sign-In, sign in with Google once and set a password in Profile → Security.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        `Email/Password sign-in is not enabled in Firebase project "${firebaseConfig.projectId}". Enable it under Authentication → Sign-in method → Email/Password.`
      );
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many failed sign-in attempts. Please wait a few minutes or reset your password.');
    }
    if (code === 'auth/user-disabled') {
      throw new Error('This account has been disabled in Firebase Authentication.');
    }
    throw new Error(err?.message || 'Email & password sign-in failed.');
  }
}

export async function createFirebaseStaffAuthAccount(payload: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ uid: string; email: string }> {
  const cleanEmail = payload.email.trim();
  const cleanName = payload.displayName.trim().slice(0, 120);
  if (!cleanEmail || payload.password.length < 8) {
    throw new Error('Provide a valid email and a password of at least 8 characters.');
  }

  // Use an isolated secondary Firebase App so creating a staff login never signs out the Owner
  const secondaryAppName = `nexaura_staff_creator_${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, payload.password);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    }
    await sendEmailVerification(cred.user).catch(() => {});
    const result = { uid: cred.user.uid, email: cred.user.email || cleanEmail };
    await signOut(secondaryAuth).catch(() => {});
    return result;
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/email-already-in-use') {
      throw new Error('This email already has a Firebase Auth login. Switch to "Link Existing UID" to authorize them by UID.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        `Email/Password sign-in is not enabled in Firebase project "${firebaseConfig.projectId}". Enable it under Authentication → Sign-in method → Email/Password.`
      );
    }
    if (code === 'auth/weak-password') {
      throw new Error('Password is too weak. Use at least 8 characters with letters and numbers.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Please enter a valid staff email address.');
    }
    throw new Error(err?.message || 'Could not create Firebase Auth account for staff.');
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function signOutAdminGoogle() {
  return signOut(adminAuth);
}

export function subscribeAdminFirebaseAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(adminAuth, callback);
}

export async function updateAdminFirebaseDisplayName(displayName: string): Promise<string> {
  const user = adminAuth.currentUser;
  if (!user) {
    throw new Error('Please sign in first to update your profile.');
  }
  const cleanName = displayName.trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }
  await updateProfile(user, { displayName: cleanName });
  return cleanName;
}

export async function updateAdminFirebasePassword(newPassword: string): Promise<void> {
  const user = adminAuth.currentUser;
  if (!user) {
    throw new Error('Please sign in first to update your password.');
  }
  if (newPassword.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  try {
    await updatePassword(user, newPassword);
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/requires-recent-login') {
      try {
        await reauthenticateWithPopup(user, adminGoogleProvider);
        await updatePassword(user, newPassword);
        return;
      } catch (reauthErr: any) {
        if (reauthErr?.code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password sign-in is not enabled in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method to set a password, or use Google Sign-In.'
          );
        }
        throw new Error(
          reauthErr?.message || 'Please sign out and sign in again before changing your password.'
        );
      }
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not enabled in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method to set a password.'
      );
    }
    if (code === 'auth/weak-password') {
      throw new Error('Password is too weak. Use a stronger mix of letters, numbers, and symbols.');
    }
    throw new Error(err?.message || 'Could not update password.');
  }
}

export async function sendAdminPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    throw new Error('No email address found for your account.');
  }
  try {
    await sendPasswordResetEmail(adminAuth, cleanEmail);
  } catch (err: any) {
    if (err?.code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not enabled in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method first.'
      );
    }
    throw new Error(err?.message || 'Could not send password reset email.');
  }
}

async function testAdminFirestoreConnection() {
  try {
    await getDocFromServer(doc(adminDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration for Admin Console.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testAdminFirestoreConnection();
}
