import * as Y from 'yjs';
import { fromB64, toB64 } from './b64';
import type { PageStore, UpdateRec } from './store';

export interface ProviderOpts {
  /** Wait this long after typing before sending (ms). */
  flushMs?: number;
  /** Write a new snapshot after this many updates since the last one. */
  compactAfter?: number;
  /** Only the teacher, or the only editor present, compacts. */
  canCompact: () => boolean;
}

const LAST_EDIT_EVERY_MS = 60_000;
/** An empty Yjs update is 2 bytes. */
const EMPTY_UPDATE = 2;

/**
 * Keeps a Yjs document in sync with one page in the database:
 * snapshot + append-only updates (spec §5.3).
 */
export class YProvider {
  readonly ready: Promise<void>;

  private flushMs: number;
  private compactAfter: number;
  private pending: Uint8Array[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastKey = '';
  private sinceSnapshot = 0;
  private lastEditAt = 0;
  private isReady = false;
  private wentOffline = false;
  private destroyed = false;
  private unsubs: Array<() => void> = [];

  constructor(
    private doc: Y.Doc,
    private store: PageStore,
    private opts: ProviderOpts,
  ) {
    this.flushMs = opts.flushMs ?? 250;
    this.compactAfter = opts.compactAfter ?? 200;
    doc.on('update', this.onLocalUpdate);
    this.ready = this.start();
  }

  private async start(): Promise<void> {
    const snap = await this.store.getSnapshot();
    if (this.destroyed) return;
    if (snap) {
      Y.applyUpdate(this.doc, fromB64(snap.s), this);
      this.lastKey = snap.upTo;
    }
    await new Promise<void>((resolve) => {
      this.unsubs.push(this.store.onUpdates(snap?.upTo || null, this.onRemote, resolve));
    });
    this.isReady = true;
    this.unsubs.push(this.store.onConnected(this.onConnected));
  }

  private onRemote = (recs: UpdateRec[]) => {
    Y.transact(
      this.doc,
      () => {
        for (const r of recs) {
          Y.applyUpdate(this.doc, fromB64(r.u), this);
          if (r.key > this.lastKey) this.lastKey = r.key;
        }
      },
      this,
    );
    this.sinceSnapshot += recs.length;
    this.maybeCompact();
  };

  private onLocalUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    this.pending.push(update);
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.flushMs);
  };

  private flush(): void {
    this.timer = null;
    if (!this.pending.length) return;
    const merged = Y.mergeUpdates(this.pending);
    this.pending = [];
    void this.store.pushUpdate(toB64(merged));
    const now = Date.now();
    if (now - this.lastEditAt >= LAST_EDIT_EVERY_MS) {
      this.lastEditAt = now;
      void this.store.touchLastEdit().catch(() => {});
    }
  }

  /**
   * After coming back online, send everything the server's newest snapshot
   * doesn't have. Covers offline edits whose keys sort before that snapshot.
   */
  private onConnected = async (connected: boolean) => {
    if (!connected) {
      this.wentOffline = true;
      return;
    }
    if (!this.isReady || !this.wentOffline) return;
    this.wentOffline = false;
    const snap = await this.store.getSnapshot();
    if (this.destroyed) return;
    const sv = snap ? Y.encodeStateVectorFromUpdate(fromB64(snap.s)) : undefined;
    const diff = Y.encodeStateAsUpdate(this.doc, sv);
    if (diff.length > EMPTY_UPDATE) void this.store.pushUpdate(toB64(diff));
  };

  private maybeCompact(): void {
    if (this.sinceSnapshot <= this.compactAfter || !this.lastKey || !this.opts.canCompact()) return;
    this.sinceSnapshot = 0;
    const s = toB64(Y.encodeStateAsUpdate(this.doc));
    this.store.writeSnapshot({ s, upTo: this.lastKey }).catch(() => {
      // someone else compacted first, or we are offline: fine
    });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer) clearTimeout(this.timer);
    this.flush();
    this.doc.off('update', this.onLocalUpdate);
    for (const u of this.unsubs) u();
    this.unsubs = [];
  }
}
