import { useEffect, useState } from 'react';
import { subscribeToAuthState, type User } from '../services/firebase/firebase.auth';

export interface CloudAuthState {
  user: User | null;
  authReady: boolean;
}

/**
 * Decouples React components from direct Firebase Auth SDK imports.
 */
export function useCloudAuth(): CloudAuthState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToAuthState((currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  return { user, authReady };
}
