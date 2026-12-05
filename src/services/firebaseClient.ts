import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { FilmProject } from '../../shared/contracts/studio.ts';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const googleProvider = new GoogleAuthProvider();

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{ providerId?: string | null; email?: string | null }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore offline — check Firebase configuration.');
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function syncUserProfilesToFirestore(user: User, role: 'OWNER' | 'ADMIN' | 'MEMBER'): Promise<void> {
  if (!user.emailVerified) return;
  try {
    await setDoc(
      doc(db, 'users_public', user.uid),
      {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Director').slice(0, 120),
        photoUrl: (user.photoURL || '').slice(0, 1000),
        role,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await setDoc(
      doc(db, 'users_private', user.uid),
      {
        uid: user.uid,
        email: (user.email || '').slice(0, 254),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    // Non-blocking profile sync; server SQLite remains authoritative for API routes
    console.warn('Profile Firestore sync skipped:', err instanceof Error ? err.message : err);
  }
}

export async function syncProjectToFirestore(project: FilmProject, currentUid: string): Promise<void> {
  if (project.ownerId !== currentUid) return;
  const projectRef = doc(db, 'projects', project.id);
  try {
    await setDoc(
      projectRef,
      {
        id: project.id,
        ownerId: project.ownerId,
        title: project.title.slice(0, 180),
        ideaPrompt: project.ideaPrompt.slice(0, 4000),
        status: project.status,
        renderEngine: project.renderEngine,
        aspectRatio: project.aspectRatio,
        durationSec: project.durationSec,
        activeVersionId: project.activeVersionId,
        thumbnailUrl: project.thumbnailUrl.slice(0, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Firestore project sync notice:', err instanceof Error ? err.message : err);
  }
}
