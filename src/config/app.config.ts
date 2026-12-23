const metaEnv: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env
    ? ((import.meta as { env?: Record<string, string | undefined> }).env ?? {})
    : {};

export type RuntimeEnvironment = 'development' | 'preview' | 'production';

function resolveRuntimeEnvironment(): RuntimeEnvironment {
  const raw = (metaEnv.VITE_APP_ENV || metaEnv.MODE || '').trim().toLowerCase();
  if (raw === 'preview' || raw === 'staging') return 'preview';
  if (raw === 'production') return 'production';
  return 'development';
}

function resolveSharedStoreId(): string {
  const candidate = (metaEnv.VITE_SHARED_STORE_ID || 'main-branch').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(candidate) ? candidate : 'main-branch';
}

export const APP_CONFIG = {
  environment: resolveRuntimeEnvironment(),
  expectedProductionProjectId: 'gen-lang-client-0329062218',
  expectedProductionDatabaseId: 'ai-studio-remixremixaishea-c32a3dc7-4600-46cb-b1ac-54c9c5e886ac',
  sharedStoreId: resolveSharedStoreId(),
  brandLogoUrl: '/assets/aistudio/AIS_Heavy_Dreams_Logo_Transparent_556cbae8.png',
  collectionLimits: {
    products: 200,
    customers: 150,
    heldCarts: 50,
    shifts: 60,
    sales: 200,
    quotations: 150,
    expenses: 200,
    services: 100,
    staff: 50,
    auditLogs: 200,
    customerTransactions: 200,
  },
  paginationPageSize: 200,
  maxRetryAttempts: 2,
} as const;
