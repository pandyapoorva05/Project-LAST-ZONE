import {
  DEFAULT_MAX_UNPROTECTED_REPLAYS,
  ReplayMetadata,
  ReplayRecording,
  ReplaySaveResult,
} from './replayTypes';

/**
 * IndexedDB-backed local storage for match replays (keeps large recordings OUT of localStorage).
 * Uses two separate object stores:
 *   - 'metadata': lightweight list records for fast Replay Library rendering
 *   - 'recordings': full snapshot/event payloads loaded only when opening a replay
 * Protects favourite replays from automatic retention cleanup.
 * Includes an automatic in-memory fallback adapter when IndexedDB is unavailable (e.g. Node tests).
 */

const DB_NAME = 'project_last_zone_replays_v1';
const DB_VERSION = 1;
const STORE_META = 'metadata';
const STORE_DATA = 'recordings';

export interface ReplayStorageOptions {
  maxUnprotectedReplays?: number;
}

export class ReplayStorage {
  private maxUnprotected: number;
  private memMeta = new Map<string, ReplayMetadata>();
  private memData = new Map<string, ReplayRecording>();
  private forceMemory: boolean;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options: ReplayStorageOptions & { useMemoryOnly?: boolean } = {}) {
    this.maxUnprotected = Math.max(1, options.maxUnprotectedReplays ?? DEFAULT_MAX_UNPROTECTED_REPLAYS);
    this.forceMemory = Boolean(options.useMemoryOnly) || typeof indexedDB === 'undefined';
  }

  public getMaxUnprotectedReplays(): number {
    return this.maxUnprotected;
  }

  public setMaxUnprotectedReplays(max: number) {
    this.maxUnprotected = Math.max(1, Math.floor(max));
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'replayId' });
          }
          if (!db.objectStoreNames.contains(STORE_DATA)) {
            db.createObjectStore(STORE_DATA, { keyPath: 'metadata.replayId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error ?? new Error('Failed to open IndexedDB replay database'));
        };
      } catch (err) {
        this.dbPromise = null;
        reject(err);
      }
    });
    return this.dbPromise;
  }

  public async saveReplay(recording: ReplayRecording): Promise<ReplaySaveResult> {
    let approxBytes = 0;
    try {
      approxBytes = JSON.stringify(recording).length;
    } catch {
      return { ok: false, error: 'Failed to serialize replay recording.', approxBytes: 0, prunedCount: 0 };
    }

    const meta: ReplayMetadata = {
      ...recording.metadata,
      approxBytes,
      available: true,
    };
    const stored: ReplayRecording = { ...recording, metadata: meta };

    if (this.forceMemory) {
      this.memMeta.set(meta.replayId, meta);
      this.memData.set(meta.replayId, stored);
      const prunedCount = await this.enforceRetentionPolicy();
      return { ok: true, approxBytes, prunedCount };
    }

    try {
      const db = await this.openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_META, STORE_DATA], 'readwrite');
        tx.objectStore(STORE_META).put(meta);
        tx.objectStore(STORE_DATA).put(stored);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      });
      const prunedCount = await this.enforceRetentionPolicy();
      return { ok: true, approxBytes, prunedCount };
    } catch (err) {
      // Fall back gracefully without breaking gameplay or AFTERMATH
      const message = err instanceof Error ? err.message : 'Replay storage quota exceeded or unavailable';
      return { ok: false, error: message, approxBytes, prunedCount: 0 };
    }
  }

  public async listMetadata(): Promise<ReplayMetadata[]> {
    if (this.forceMemory) {
      return Array.from(this.memMeta.values()).sort((a, b) =>
        b.createdAtIso.localeCompare(a.createdAtIso),
      );
    }

    try {
      const db = await this.openDb();
      const items = await new Promise<ReplayMetadata[]>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => resolve((req.result as ReplayMetadata[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Failed to list replay metadata'));
      });
      return items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    } catch {
      return [];
    }
  }

  public async loadReplay(replayId: string): Promise<ReplayRecording | null> {
    if (this.forceMemory) {
      return this.memData.get(replayId) ?? null;
    }

    try {
      const db = await this.openDb();
      const found = await new Promise<ReplayRecording | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_DATA, 'readonly');
        const req = tx.objectStore(STORE_DATA).get(replayId);
        req.onsuccess = () => resolve(req.result as ReplayRecording | undefined);
        req.onerror = () => reject(req.error ?? new Error('Failed to load replay data'));
      });
      return found ?? null;
    } catch {
      return null;
    }
  }

  public async deleteReplay(replayId: string): Promise<boolean> {
    if (this.forceMemory) {
      const had = this.memMeta.delete(replayId);
      this.memData.delete(replayId);
      return had;
    }

    try {
      const db = await this.openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_META, STORE_DATA], 'readwrite');
        tx.objectStore(STORE_META).delete(replayId);
        tx.objectStore(STORE_DATA).delete(replayId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete replay'));
      });
      return true;
    } catch {
      return false;
    }
  }

  public async setFavourite(replayId: string, favourite: boolean): Promise<ReplayMetadata | null> {
    if (this.forceMemory) {
      const m = this.memMeta.get(replayId);
      if (!m) return null;
      const updated: ReplayMetadata = { ...m, favourite };
      this.memMeta.set(replayId, updated);
      const d = this.memData.get(replayId);
      if (d) this.memData.set(replayId, { ...d, metadata: updated });
      if (!favourite) await this.enforceRetentionPolicy();
      return updated;
    }

    try {
      const db = await this.openDb();
      const existing = await new Promise<ReplayMetadata | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).get(replayId);
        req.onsuccess = () => resolve(req.result as ReplayMetadata | undefined);
        req.onerror = () => reject(req.error ?? new Error('Failed to fetch metadata'));
      });
      if (!existing) return null;
      const updated: ReplayMetadata = { ...existing, favourite };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readwrite');
        tx.objectStore(STORE_META).put(updated);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to update favourite status'));
      });
      if (!favourite) await this.enforceRetentionPolicy();
      return updated;
    } catch {
      return null;
    }
  }

  /**
   * Retains strictly the latest `maxUnprotected` non-favourite replays.
   * Favourite replays are always protected from automatic cleanup.
   */
  public async enforceRetentionPolicy(): Promise<number> {
    const all = await this.listMetadata();
    const unprotected = all.filter((m) => !m.favourite);
    if (unprotected.length <= this.maxUnprotected) return 0;

    const toPrune = unprotected.slice(this.maxUnprotected);
    let pruned = 0;
    for (const item of toPrune) {
      const ok = await this.deleteReplay(item.replayId);
      if (ok) pruned += 1;
    }
    return pruned;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
