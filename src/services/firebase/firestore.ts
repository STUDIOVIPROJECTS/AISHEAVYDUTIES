import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { firebaseApp } from './firebase.app';
import { auth } from './firebase.auth';
import { firebaseConfig } from './firebase.config';

export const db: Firestore = initializeFirestore(
  firebaseApp,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  firebaseConfig.firestoreDatabaseId
);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export type DatabaseErrorCategory =
  | 'permission-denied'
  | 'offline-or-network'
  | 'quota-exceeded'
  | 'config-mismatch'
  | 'not-found'
  | 'unknown';

export interface FirestoreErrorInfo {
  error: string;
  category: DatabaseErrorCategory;
  operationType: OperationType;
  path: string | null;
  projectId: string;
  databaseId: string;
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

export function classifyDatabaseError(error: unknown): DatabaseErrorCategory {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();

  if (code.includes('permission-denied') || msg.includes('permission-denied') || msg.includes('insufficient permissions')) {
    return 'permission-denied';
  }
  if (code.includes('resource-exhausted') || msg.includes('quota exceeded')) {
    return 'quota-exceeded';
  }
  if (code.includes('not-found') || msg.includes('database (default) does not exist') || msg.includes('project id mismatch')) {
    return msg.includes('database') || msg.includes('project') ? 'config-mismatch' : 'not-found';
  }
  if (
    code.includes('unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  ) {
    return 'offline-or-network';
  }
  return 'unknown';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const category = classifyDatabaseError(error);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    category,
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
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{
  connected: boolean;
  category?: DatabaseErrorCategory;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { connected: true };
  } catch (error) {
    const category = classifyDatabaseError(error);
    if (category === 'offline-or-network' || category === 'config-mismatch') {
      console.error('Firestore connectivity check issue:', category);
      return { connected: false, category };
    }
    // Permission denied simply confirms Firestore responded while unauthenticated
    return { connected: true };
  }
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 250
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const category = classifyDatabaseError(err);
      if (category !== 'offline-or-network' || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
    }
  }
  throw lastError;
}
