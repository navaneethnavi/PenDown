/**
 * What the sync provider needs from the database, for one page.
 * `rtdbStore` (Firebase) and `MemoryStore` (tests) implement it.
 */
export interface UpdateRec {
  key: string;
  u: string;
}

/** Old Firepad data of a page (read only). */
export interface LegacyPage {
  checkpoint?: unknown;
  history?: Record<string, unknown>;
}

export interface Snapshot {
  s: string;
  upTo: string;
}

export interface PageStore {
  getSnapshot(): Promise<Snapshot | null>;
  /** Calls `cb` for every update with key >= startAtKey (all if null), now and later. */
  onUpdates(startAtKey: string | null, cb: (recs: UpdateRec[]) => void, onInitialLoaded: () => void): () => void;
  /** Adds an update. Resolves with its key once the server accepts it; rejects if the server refuses it. */
  pushUpdate(u: string): Promise<string>;
  /** Rejects unless `upTo` names an existing update ('' only for a page's first snapshot). */
  writeSnapshot(s: Snapshot): Promise<void>;
  touchLastEdit(): Promise<void>;
  onConnected(cb: (connected: boolean) => void): () => void;

  // --- one-time migration of old Firepad pages (spec §5.4) ---
  /** True if the page has at least one v2 update. */
  hasUpdates(): Promise<boolean>;
  /** Reads /<pageId>/checkpoint and /<pageId>/history; null if neither exists. */
  getLegacy(): Promise<LegacyPage | null>;
  /** Transaction on meta/migratedFrom: absent → "firepad-pending:<clientId>". True if we got it. */
  tryLock(clientId: string): Promise<boolean>;
  /** Current meta/migratedFrom value. */
  getLock(): Promise<string | null>;
  /** Removes a pending lock (rules allow only pending ones). */
  clearLock(): Promise<void>;
  /** meta/migratedFrom = "firepad", meta/created = server time. */
  finishMigration(): Promise<void>;
}

interface Sub {
  startAt: string | null;
  cb: (recs: UpdateRec[]) => void;
  seen: Set<string>;
}

/** A fake "server" shared by several MemoryStores (one per simulated browser). */
export class MemoryServer {
  snapshot: Snapshot | null = null;
  records: UpdateRec[] = [];
  pushCount = 0;
  snapshotWrites = 0;
  lastEditWrites = 0;
  getSnapshotCalls = 0;
  /** Same limit as the database rules. */
  maxUpdateLen = 1_000_000;
  /** Test switch: refuse every new update, as a locked page does for non-owners. */
  refusePushes = false;
  legacy: LegacyPage | null = null;
  meta: { migratedFrom?: string; created?: number } = {};
  readonly stores = new Set<MemoryStore>();
  private counter = 0;

  nextKey(): string {
    return '-' + String(++this.counter).padStart(8, '0');
  }

  /** Test helper: put an update on the server directly. Returns its key. */
  addRecord(u: string): string {
    const key = this.nextKey();
    this.receive({ key, u });
    return key;
  }

  /** Test helper: put an update with a chosen key on the server. */
  addRecordWithKey(key: string, u: string): void {
    this.receive({ key, u });
  }

  receive(rec: UpdateRec): void {
    this.records.push(rec);
    this.records.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const s of this.stores) s.deliver();
  }
}

/** In-memory PageStore that behaves like Firebase for the cases the provider cares about. */
export class MemoryStore implements PageStore {
  private online = true;
  private subs = new Set<Sub>();
  private queued: UpdateRec[] = [];
  private connCbs = new Set<(c: boolean) => void>();

  constructor(private server: MemoryServer) {
    server.stores.add(this);
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (online) {
      const q = this.queued;
      this.queued = [];
      for (const rec of q) this.server.receive(rec);
      this.deliver();
    }
    for (const cb of this.connCbs) cb(online);
  }

  /** Sends this browser any server records it hasn't seen yet. */
  deliver(): void {
    if (!this.online) return;
    for (const sub of this.subs) {
      const fresh = this.server.records.filter(
        (r) => (sub.startAt === null || r.key >= sub.startAt) && !sub.seen.has(r.key),
      );
      if (!fresh.length) continue;
      for (const r of fresh) sub.seen.add(r.key);
      sub.cb(fresh);
    }
  }

  async getSnapshot(): Promise<Snapshot | null> {
    this.server.getSnapshotCalls++;
    return this.server.snapshot ? { ...this.server.snapshot } : null;
  }

  onUpdates(startAtKey: string | null, cb: (recs: UpdateRec[]) => void, onInitialLoaded: () => void): () => void {
    const sub: Sub = { startAt: startAtKey, cb, seen: new Set() };
    this.subs.add(sub);
    this.deliver();
    onInitialLoaded();
    return () => this.subs.delete(sub);
  }

  async pushUpdate(u: string): Promise<string> {
    if (u.length > this.server.maxUpdateLen) throw new Error('PERMISSION_DENIED: update too large');
    if (this.server.refusePushes) throw new Error('PERMISSION_DENIED: page is locked');
    const rec = { key: this.server.nextKey(), u };
    this.server.pushCount++;
    if (this.online) this.server.receive(rec);
    else this.queued.push(rec);
    return rec.key;
  }

  async writeSnapshot(s: Snapshot): Promise<void> {
    if (!this.online) throw new Error('offline');
    const cur = this.server.snapshot;
    const ok = s.upTo === '' ? !cur : this.server.records.some((r) => r.key === s.upTo);
    if (!ok) throw new Error('PERMISSION_DENIED');
    this.server.snapshot = { ...s };
    this.server.snapshotWrites++;
  }

  async touchLastEdit(): Promise<void> {
    this.server.lastEditWrites++;
  }

  async hasUpdates(): Promise<boolean> {
    return this.server.records.length > 0;
  }

  async getLegacy(): Promise<LegacyPage | null> {
    return this.server.legacy ? structuredClone(this.server.legacy) : null;
  }

  async tryLock(clientId: string): Promise<boolean> {
    if (this.server.meta.migratedFrom != null) return false;
    this.server.meta.migratedFrom = `firepad-pending:${clientId}`;
    return true;
  }

  async getLock(): Promise<string | null> {
    return this.server.meta.migratedFrom ?? null;
  }

  async clearLock(): Promise<void> {
    if (this.server.meta.migratedFrom?.startsWith('firepad-pending:')) delete this.server.meta.migratedFrom;
  }

  async finishMigration(): Promise<void> {
    this.server.meta.migratedFrom = 'firepad';
    this.server.meta.created ??= Date.now();
  }

  onConnected(cb: (connected: boolean) => void): () => void {
    this.connCbs.add(cb);
    queueMicrotask(() => cb(this.online));
    return () => this.connCbs.delete(cb);
  }
}
