import { createContext, useContext, type ReactNode } from 'react';
import { APP_CONFIG } from '../config/app.config';
import { useCloudAuth } from '../hooks/useCloudAuth';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import {
  firebaseConfig,
  signInWithGoogle,
  signOutUser,
  type User,
} from '../lib/firebase';

export interface CloudSyncContextValue {
  user: User | null;
  authReady: boolean;
  isOnline: boolean;
  sharedStoreId: string;
  projectId: string;
  databaseId: string;
  configSource: 'env' | 'applet-config';
  signIn: () => Promise<User>;
  signOut: () => Promise<void>;
}

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export function CloudSyncProvider({ children }: { children: ReactNode }) {
  const { user, authReady } = useCloudAuth();
  const isOnline = useNetworkStatus();

  return (
    <CloudSyncContext.Provider
      value={{
        user,
        authReady,
        isOnline,
        sharedStoreId: APP_CONFIG.sharedStoreId,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        configSource: firebaseConfig.source,
        signIn: signInWithGoogle,
        signOut: signOutUser,
      }}
    >
      {children}
    </CloudSyncContext.Provider>
  );
}

export function useCloudSyncContext(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) {
    throw new Error('useCloudSyncContext must be used inside <CloudSyncProvider>.');
  }
  return ctx;
}
