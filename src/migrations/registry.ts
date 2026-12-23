/**
 * Controlled, versioned, non-destructive migration framework.
 *
 * IMPORTANT:
 * - Migrations NEVER run automatically during `vite build` or Vercel deployments.
 * - Every migration must be idempotent, preserve existing records, and document recovery.
 */

export interface MigrationContext {
  environment: 'development' | 'preview' | 'production' | 'test';
  appliedVersions: Set<string>;
  recordApplied: (version: string, description: string) => Promise<void>;
  execute: (stepName: string) => Promise<void>;
}

export interface MigrationDefinition {
  version: string;
  description: string;
  destructive: false;
  recoveryNote: string;
  up: (ctx: MigrationContext) => Promise<void>;
}

export const MIGRATION_REGISTRY: readonly MigrationDefinition[] = [
  {
    version: '2026-12-21-001-soft-archive-fields',
    description:
      'Document optional archived/deletedAt fields on quotations and expenses (backward-compatible; existing records remain readable without backfill).',
    destructive: false,
    recoveryNote:
      'No existing records are modified or removed. Revert rules/code to roll back immediately.',
    up: async (ctx) => {
      await ctx.execute('verify-optional-soft-archive-schema');
    },
  },
  {
    version: '2026-12-21-002-hashed-staff-pins',
    description:
      'Support salted SHA-256 pinHash/pinSalt alongside legacy pinCode on staff records. Records upgrade opportunistically on verified sign-in.',
    destructive: false,
    recoveryNote:
      'Legacy pinCode fields remain readable until upgraded; keep pre-migration JSON export offline.',
    up: async (ctx) => {
      await ctx.execute('verify-staff-pin-hash-support');
    },
  },
  {
    version: '2026-12-21-003-company-profile-doc',
    description:
      'Add compact /stores/{storeId}/config/profile document path for extended letterhead, MoMo, and bank preferences (excluding large base64 logos).',
    destructive: false,
    recoveryNote:
      'Additive subcollection path only; removing/ignoring the doc restores prior behavior.',
    up: async (ctx) => {
      await ctx.execute('verify-company-profile-path');
    },
  },
  {
    version: '2026-12-22-004-migration-ledger-doc',
    description:
      'Add /stores/{storeId}/config/migrations metadata document to track applied non-destructive migration versions in Firestore.',
    destructive: false,
    recoveryNote:
      'Additive metadata document only; business collections remain completely untouched.',
    up: async (ctx) => {
      await ctx.execute('verify-migration-ledger-path');
    },
  },
];

export interface MigrationRunSummary {
  applied: string[];
  skipped: string[];
}

export function previewPendingMigrations(
  appliedVersions: Set<string>,
  registry: readonly MigrationDefinition[] = MIGRATION_REGISTRY
): { pending: MigrationDefinition[]; alreadyApplied: string[] } {
  const pending: MigrationDefinition[] = [];
  const alreadyApplied: string[] = [];

  for (const migration of registry) {
    if (appliedVersions.has(migration.version)) {
      alreadyApplied.push(migration.version);
    } else {
      pending.push(migration);
    }
  }

  return { pending, alreadyApplied };
}

export async function runPendingMigrations(
  ctx: MigrationContext,
  registry: readonly MigrationDefinition[] = MIGRATION_REGISTRY
): Promise<MigrationRunSummary> {
  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of registry) {
    if (migration.destructive) {
      throw new Error(
        `Refusing to run destructive migration "${migration.version}" automatically.`
      );
    }
    if (ctx.appliedVersions.has(migration.version)) {
      skipped.push(migration.version);
      continue;
    }
    await migration.up(ctx);
    await ctx.recordApplied(migration.version, migration.description);
    ctx.appliedVersions.add(migration.version);
    applied.push(migration.version);
  }

  return { applied, skipped };
}
