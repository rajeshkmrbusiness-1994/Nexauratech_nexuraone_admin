import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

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

export async function signOutAdminGoogle() {
  return signOut(adminAuth);
}

export function subscribeAdminFirebaseAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(adminAuth, callback);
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
