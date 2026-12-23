import baseAppletConfig from '../../../firebase-applet-config.json';
import { APP_CONFIG, type RuntimeEnvironment } from '../../config/app.config';

export interface ValidatedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
  measurementId?: string;
  source: 'env' | 'applet-config';
}

const REQUIRED_FIELDS: Array<
  keyof Omit<ValidatedFirebaseConfig, 'source' | 'measurementId'>
> = [
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
  'firestoreDatabaseId',
];

const ENV_KEY_MAP: Record<string, string> = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
  firestoreDatabaseId: 'VITE_FIREBASE_DATABASE_ID',
};

export interface FirebaseEnvInput {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_DATABASE_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
  VITE_ALLOW_PROJECT_OVERRIDE?: string;
  VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT?: string;
  VITE_APP_ENV?: string;
}

function readMetaEnv(): FirebaseEnvInput {
  if (typeof import.meta === 'undefined') return {};
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (!raw) return {};
  return {
    VITE_FIREBASE_API_KEY: raw.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: raw.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: raw.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_STORAGE_BUCKET: raw.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_FIREBASE_MESSAGING_SENDER_ID: raw.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: raw.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_DATABASE_ID: raw.VITE_FIREBASE_DATABASE_ID,
    VITE_FIREBASE_MEASUREMENT_ID: raw.VITE_FIREBASE_MEASUREMENT_ID,
    VITE_ALLOW_PROJECT_OVERRIDE: raw.VITE_ALLOW_PROJECT_OVERRIDE,
    VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT: raw.VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT,
    VITE_APP_ENV: raw.VITE_APP_ENV,
  };
}

/**
 * Resolves Firebase configuration from VITE_FIREBASE_* environment variables when
 * supplied, or falls back deterministically to firebase-applet-config.json inside
 * AI Studio. Refuses partial configuration, missing keys, and unintended project mismatches.
 */
export function resolveFirebaseConfig(
  configInput?: Partial<Omit<ValidatedFirebaseConfig, 'source'>>,
  options?: {
    expectedProjectId?: string;
    allowProjectOverride?: boolean;
    env?: FirebaseEnvInput;
    environment?: RuntimeEnvironment;
  }
): ValidatedFirebaseConfig {
  const env = options?.env ?? readMetaEnv();
  const hasAnyEnvVar = Boolean(
    env.VITE_FIREBASE_API_KEY?.trim() ||
      env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ||
      env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
      env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
      env.VITE_FIREBASE_APP_ID?.trim()
  );

  const usingEnv = !configInput && hasAnyEnvVar;
  const source: ValidatedFirebaseConfig['source'] = usingEnv ? 'env' : 'applet-config';

  const rawInput: Partial<Omit<ValidatedFirebaseConfig, 'source'>> = configInput
    ? configInput
    : usingEnv
      ? {
          apiKey: env.VITE_FIREBASE_API_KEY,
          authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
          projectId: env.VITE_FIREBASE_PROJECT_ID,
          storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
          messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
          appId: env.VITE_FIREBASE_APP_ID,
          firestoreDatabaseId:
            env.VITE_FIREBASE_DATABASE_ID?.trim() ||
            (!env.VITE_FIREBASE_PROJECT_ID?.trim() ||
            env.VITE_FIREBASE_PROJECT_ID.trim() === baseAppletConfig.projectId
              ? baseAppletConfig.firestoreDatabaseId
              : '(default)'),
          measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
        }
      : baseAppletConfig;

  const resolved: ValidatedFirebaseConfig = {
    apiKey: (rawInput.apiKey || '').trim(),
    authDomain: (rawInput.authDomain || '').trim(),
    projectId: (rawInput.projectId || '').trim(),
    storageBucket: (rawInput.storageBucket || '').trim(),
    messagingSenderId: (rawInput.messagingSenderId || '').trim(),
    appId: (rawInput.appId || '').trim(),
    firestoreDatabaseId: (rawInput.firestoreDatabaseId || '(default)').trim(),
    measurementId: (rawInput.measurementId || '').trim() || undefined,
    source,
  };

  const missing = REQUIRED_FIELDS.filter((key) => !resolved[key]);
  if (missing.length > 0) {
    const names = usingEnv
      ? missing.map((key) => ENV_KEY_MAP[key] ?? key)
      : missing;
    throw new Error(
      `[Firebase Config Error] Missing required configuration field(s): ${names.join(', ')}. ` +
        (usingEnv
          ? 'Verify your VITE_FIREBASE_* environment variables.'
          : 'Check firebase-applet-config.json or VITE_FIREBASE_* environment variables.')
    );
  }

  const expectedProjectId =
    options?.expectedProjectId ??
    baseAppletConfig.projectId ??
    APP_CONFIG.expectedProductionProjectId;
  const allowOverride =
    options?.allowProjectOverride ?? env.VITE_ALLOW_PROJECT_OVERRIDE === 'true';

  if (
    expectedProjectId &&
    resolved.projectId !== expectedProjectId &&
    !allowOverride
  ) {
    throw new Error(
      `[Firebase Config Error] Project ID mismatch: configured "${resolved.projectId}" ` +
        `does not match expected "${expectedProjectId}". Set VITE_ALLOW_PROJECT_OVERRIDE=true only for intentional staging projects.`
    );
  }

  const runtimeEnv =
    options?.environment ??
    (env.VITE_APP_ENV === 'preview'
      ? 'preview'
      : env.VITE_APP_ENV === 'production'
        ? 'production'
        : APP_CONFIG.environment);
  const requireIsolatedPreview = env.VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT === 'true';

  if (
    runtimeEnv === 'preview' &&
    requireIsolatedPreview &&
    expectedProjectId &&
    resolved.projectId === expectedProjectId
  ) {
    throw new Error(
      `[Firebase Config Error] Preview environment isolation is active (VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT=true), ` +
        `but preview is still pointing to production project "${expectedProjectId}".`
    );
  }

  return resolved;
}

export const firebaseConfig: ValidatedFirebaseConfig = resolveFirebaseConfig();
