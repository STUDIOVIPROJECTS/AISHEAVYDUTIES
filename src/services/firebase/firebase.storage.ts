import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { firebaseApp } from './firebase.app';

/**
 * Centralized Firebase Storage instance connected to the validated bucket.
 */
export const storage: FirebaseStorage = getStorage(firebaseApp);
