export { firebaseApp } from '../services/firebase/firebase.app';
export {
  auth,
  changeCurrentUserPassword,
  provisionStaffAuthAccount,
  reloadCurrentUser,
  resendCurrentUserVerification,
  sendStaffPasswordReset,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutUser,
  subscribeToAuthState,
  type StaffAuthProvisionResult,
  type User,
} from '../services/firebase/firebase.auth';
export {
  firebaseConfig,
  resolveFirebaseConfig,
  type ValidatedFirebaseConfig,
} from '../services/firebase/firebase.config';
export { storage } from '../services/firebase/firebase.storage';
export {
  classifyDatabaseError,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
  withRetry,
  type DatabaseErrorCategory,
  type FirestoreErrorInfo,
} from '../services/firebase/firestore';
