import type {
  ExtendedCompanyProfile,
  StoreBackupData,
  StoreBackupSnapshot,
  StoreSettings,
} from '../types/pos';
import { isSafeDocId, sanitizeStaffForExport } from './security';

export const BACKUP_SCHEMA_VERSION = 2;

export function buildBackupSnapshot(
  data: StoreBackupData,
  source: StoreBackupSnapshot['source'] = 'local-state'
): StoreBackupSnapshot {
  const sanitizedStaff = data.staff.map(sanitizeStaffForExport);
  const cleanData: StoreBackupData = {
    ...data,
    staff: sanitizedStaff,
  };

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    source,
    recordCounts: {
      products: cleanData.products.length,
      customers: cleanData.customers.length,
      heldCarts: cleanData.heldCarts.length,
      shifts: cleanData.shifts.length,
      sales: cleanData.sales.length,
      quotations: cleanData.quotations.length,
      expenses: cleanData.expenses.length,
      services: cleanData.services.length,
      staff: cleanData.staff.length,
      auditLogs: cleanData.auditLogs.length,
      ...(cleanData.customerTransactions ? { customerTransactions: cleanData.customerTransactions.length } : {}),
    },
    data: cleanData,
  };
}

export interface ParsedBackupResult {
  ok: true;
  schemaVersion: number;
  exportedAt: string;
  partialData: Partial<StoreBackupData>;
  counts: Record<string, number>;
}

export interface ParsedBackupError {
  ok: false;
  error: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function filterValidRecords<T extends { id?: unknown }>(list: unknown): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is T => isPlainObject(item) && isSafeDocId(item.id));
}

/**
 * Parses and validates both v2 full snapshots and legacy v1 snapshots
 * without mutating live application state.
 */
export function parseAndValidateBackup(rawJson: string): ParsedBackupResult | ParsedBackupError {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Backup root must be a JSON object.' };
  }

  // Support v2 envelope ({ schemaVersion, data }) and legacy v1 flat snapshots
  const payload =
    parsed.schemaVersion === BACKUP_SCHEMA_VERSION && isPlainObject(parsed.data)
      ? parsed.data
      : parsed;

  const partialData: Partial<StoreBackupData> = {};
  const counts: Record<string, number> = {};

  if (isPlainObject(payload.settings)) {
    partialData.settings = payload.settings as unknown as StoreSettings;
  } else if (isPlainObject(payload.storeSettings)) {
    partialData.settings = payload.storeSettings as unknown as StoreSettings;
  }

  if (isPlainObject(payload.companyProfile)) {
    partialData.companyProfile = payload.companyProfile as unknown as ExtendedCompanyProfile;
  }

  const listFields = [
    'products',
    'customers',
    'heldCarts',
    'shifts',
    'sales',
    'quotations',
    'expenses',
    'services',
    'staff',
    'auditLogs',
    'customerTransactions',
  ] as const;

  for (const field of listFields) {
    if (field in payload) {
      if (!Array.isArray(payload[field])) {
        return { ok: false, error: `Invalid "${field}" collection in backup file.` };
      }
      const validItems = filterValidRecords(payload[field]);
      (partialData as Record<string, unknown>)[field] = validItems;
      counts[field] = validItems.length;
    }
  }

  if (
    !partialData.settings &&
    !partialData.companyProfile &&
    Object.keys(counts).length === 0
  ) {
    return { ok: false, error: 'Backup file contains no recognizable POS records.' };
  }

  return {
    ok: true,
    schemaVersion:
      typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1,
    exportedAt:
      typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    partialData,
    counts,
  };
}

/**
 * Non-destructive merge: keeps every existing record intact and only adds
 * records whose ID does not already exist in the current dataset.
 * Never deletes or overwrites live historical transactions.
 */
export function mergeByIdNonDestructive<T extends { id: string }>(
  existing: T[],
  incoming: T[]
): { merged: T[]; addedCount: number; skippedCount: number } {
  const seen = new Set(existing.map((item) => item.id));
  const additions: T[] = [];
  let skippedCount = 0;

  for (const item of incoming) {
    if (seen.has(item.id)) {
      skippedCount += 1;
    } else {
      seen.add(item.id);
      additions.push(item);
    }
  }

  return {
    merged: [...existing, ...additions],
    addedCount: additions.length,
    skippedCount,
  };
}
