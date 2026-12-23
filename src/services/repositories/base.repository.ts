import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
  type WhereFilterOp,
} from 'firebase/firestore';
import { APP_CONFIG } from '../../config/app.config';
import {
  db,
  handleFirestoreError,
  OperationType,
  withRetry,
} from '../firebase/firestore';

export interface ListResult<T> {
  items: T[];
  truncated: boolean;
}

export interface PaginatedPage<T> {
  items: T[];
  hasMore: boolean;
  lastId: string | null;
}

export interface QueryFilterClause {
  field: string;
  op: WhereFilterOp;
  value: unknown;
}

export interface IStoreEntityRepository<T extends { id: string }> {
  getById(storeId: string, id: string): Promise<T | null>;
  list(storeId: string, maxItems?: number): Promise<ListResult<T>>;
  listPage(
    storeId: string,
    pageSize?: number,
    afterDocId?: string | null
  ): Promise<PaginatedPage<T>>;
  getAllPaginated(storeId: string, pageSize?: number): Promise<T[]>;
  findByField(
    storeId: string,
    field: string,
    value: unknown,
    maxItems?: number
  ): Promise<T[]>;
  exists(storeId: string, id: string): Promise<boolean>;
  count(storeId: string): Promise<number>;
  create(storeId: string, entity: T): Promise<void>;
  update(storeId: string, id: string, patch: Record<string, unknown>): Promise<void>;
  softArchive(storeId: string, id: string): Promise<void>;
  remove(storeId: string, id: string): Promise<void>;
}

export function stripFirestoreMeta<T extends Record<string, unknown>>(
  raw: T
): Omit<T, 'ownerId' | 'createdAt' | 'updatedAt'> {
  const copy = { ...raw };
  delete copy.ownerId;
  delete copy.createdAt;
  delete copy.updatedAt;
  return copy;
}

export function stripUndefinedFields<T extends Record<string, unknown>>(
  obj: T
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Reusable base repository encapsulating all low-level Firestore communication
 * for subcollections under `/stores/{storeId}/{subcollection}`.
 */
export class BaseFirestoreSubcollectionRepository<T extends { id: string }>
  implements IStoreEntityRepository<T>
{
  protected readonly subcollection: string;
  protected readonly defaultLimit: number;
  protected readonly allowHardDelete: boolean;

  constructor(
    subcollection: string,
    defaultLimit: number = APP_CONFIG.paginationPageSize,
    allowHardDelete = false
  ) {
    this.subcollection = subcollection;
    this.defaultLimit = defaultLimit;
    this.allowHardDelete = allowHardDelete;
  }

  protected docPath(storeId: string, id: string): string {
    return `stores/${storeId}/${this.subcollection}/${id}`;
  }

  protected colPath(storeId: string): string {
    return `stores/${storeId}/${this.subcollection}`;
  }

  protected docRef(storeId: string, id: string) {
    return doc(db, 'stores', storeId, this.subcollection, id);
  }

  protected colRef(storeId: string) {
    return collection(db, 'stores', storeId, this.subcollection);
  }

  async exists(storeId: string, id: string): Promise<boolean> {
    try {
      const snap = await withRetry(() => getDoc(this.docRef(storeId, id)));
      return snap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, this.docPath(storeId, id));
    }
  }

  async getById(storeId: string, id: string): Promise<T | null> {
    try {
      const snap = await withRetry(() => getDoc(this.docRef(storeId, id)));
      if (!snap.exists()) return null;
      return stripFirestoreMeta(snap.data()) as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, this.docPath(storeId, id));
    }
  }

  async list(storeId: string, maxItems = this.defaultLimit): Promise<ListResult<T>> {
    try {
      const snap = await withRetry(() =>
        getDocs(query(this.colRef(storeId), limit(maxItems)))
      );
      return {
        items: snap.docs.map((d) => stripFirestoreMeta(d.data()) as T),
        truncated: snap.docs.length >= maxItems,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, this.colPath(storeId));
    }
  }

  async count(storeId: string): Promise<number> {
    try {
      const snap = await withRetry(() => getCountFromServer(this.colRef(storeId)));
      return snap.data().count;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, this.colPath(storeId));
    }
  }

  async listPage(
    storeId: string,
    pageSize: number = APP_CONFIG.paginationPageSize,
    afterDocId?: string | null
  ): Promise<PaginatedPage<T>> {
    try {
      const safePageSize = Math.max(1, Math.min(500, Math.round(pageSize)));
      const q: Query<DocumentData> = afterDocId
        ? query(
            this.colRef(storeId),
            orderBy(documentId()),
            startAfter(afterDocId),
            limit(safePageSize + 1)
          )
        : query(this.colRef(storeId), orderBy(documentId()), limit(safePageSize + 1));

      const snap = await withRetry(() => getDocs(q));
      const hasMore = snap.docs.length > safePageSize;
      const pageDocs = hasMore ? snap.docs.slice(0, safePageSize) : snap.docs;
      return {
        items: pageDocs.map((d) => stripFirestoreMeta(d.data()) as T),
        hasMore,
        lastId: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1].id : null,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, this.colPath(storeId));
    }
  }

  async findByField(
    storeId: string,
    field: string,
    value: unknown,
    maxItems = this.defaultLimit
  ): Promise<T[]> {
    try {
      const snap = await withRetry(() =>
        getDocs(query(this.colRef(storeId), where(field, '==', value), limit(maxItems)))
      );
      return snap.docs.map((d) => stripFirestoreMeta(d.data()) as T);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, this.colPath(storeId));
    }
  }

  async queryWhere(
    storeId: string,
    clauses: QueryFilterClause[],
    maxItems = this.defaultLimit
  ): Promise<T[]> {
    try {
      const constraints = clauses.map((c) => where(c.field, c.op, c.value));
      const snap = await withRetry(() =>
        getDocs(query(this.colRef(storeId), ...constraints, limit(maxItems)))
      );
      return snap.docs.map((d) => stripFirestoreMeta(d.data()) as T);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, this.colPath(storeId));
    }
  }

  async getAllPaginated(
    storeId: string,
    pageSize = APP_CONFIG.paginationPageSize
  ): Promise<T[]> {
    const results: T[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    const colRef = this.colRef(storeId);

    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(colRef, orderBy(documentId()), startAfter(cursor), limit(pageSize))
        : query(colRef, orderBy(documentId()), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await withRetry(() => getDocs(q)).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, this.colPath(storeId))
      );
      if (snap.empty) break;
      const docs = snap.docs;
      for (const d of docs) {
        results.push(stripFirestoreMeta(d.data()) as T);
      }
      if (docs.length < pageSize) break;
      cursor = docs[docs.length - 1];
    }

    return results;
  }

  subscribe(
    storeId: string,
    onData: (items: T[], truncated: boolean) => void,
    onError: (error: unknown, path: string) => void,
    maxItems = this.defaultLimit,
    orderConfig?: { field: string; direction?: 'asc' | 'desc' }
  ): Unsubscribe {
    const path = this.colPath(storeId);
    const q = orderConfig
      ? query(
          this.colRef(storeId),
          orderBy(orderConfig.field, orderConfig.direction ?? 'desc'),
          limit(maxItems)
        )
      : query(this.colRef(storeId), limit(maxItems));

    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => stripFirestoreMeta(d.data()) as T);
        onData(items, snap.docs.length >= maxItems);
      },
      (err) => {
        onError(err, path);
      }
    );
  }

  async create(storeId: string, entity: T): Promise<void> {
    try {
      await setDoc(this.docRef(storeId, entity.id), {
        ...stripUndefinedFields(entity as unknown as Record<string, unknown>),
        ownerId: storeId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, this.docPath(storeId, entity.id));
    }
  }

  async update(
    storeId: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    try {
      await updateDoc(this.docRef(storeId, id), {
        ...stripUndefinedFields(patch),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, this.docPath(storeId, id));
    }
  }

  async updateIfExists(
    storeId: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<boolean> {
    const present = await this.exists(storeId, id);
    if (!present) return false;
    await this.update(storeId, id, patch);
    return true;
  }

  async upsert(
    storeId: string,
    entity: T,
    patch?: Record<string, unknown>
  ): Promise<'created' | 'updated'> {
    const present = await this.exists(storeId, entity.id);
    if (present) {
      const { id: _id, ...rest } = entity as Record<string, unknown>;
      await this.update(storeId, entity.id, patch ?? rest);
      return 'updated';
    }
    await this.create(storeId, entity);
    return 'created';
  }

  async softArchive(storeId: string, id: string): Promise<void> {
    await this.updateIfExists(storeId, id, {
      archived: true,
      deletedAt: new Date().toISOString(),
    });
  }

  async remove(storeId: string, id: string): Promise<void> {
    if (!this.allowHardDelete) {
      await this.softArchive(storeId, id);
      return;
    }
    try {
      await deleteDoc(this.docRef(storeId, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, this.docPath(storeId, id));
    }
  }
}
