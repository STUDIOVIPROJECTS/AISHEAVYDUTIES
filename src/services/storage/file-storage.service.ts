import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { isSafeDocId } from '../../lib/security';
import { storage } from '../firebase/firebase.storage';

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export interface UploadResult {
  path: string;
  url: string;
}

/**
 * Uploads a validated brand logo to Firebase Storage (keeping large image binaries
 * outside Firestore's 1 MB document size limit).
 */
export async function uploadStoreLogo(
  storeId: string,
  file: File
): Promise<UploadResult> {
  if (!isSafeDocId(storeId)) {
    throw new Error('Invalid store identifier for logo upload.');
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Logo must be a PNG, JPEG, WebP, or SVG image.');
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new Error('Logo file exceeds the 2 MB upload limit.');
  }

  const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'png';
  const storagePath = `stores/${storeId}/branding/logo-${Date.now()}.${ext}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, file, {
    contentType: file.type,
    cacheControl: 'public, max-age=31536000',
  });

  const url = await getDownloadURL(storageRef);
  return { path: storagePath, url };
}

export async function removeStoredFile(storagePath: string): Promise<void> {
  if (!storagePath.trim()) return;
  const storageRef = ref(storage, storagePath);
  await deleteObject(storageRef);
}
