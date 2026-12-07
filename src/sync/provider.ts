import * as Y from 'yjs';
import { fromB64, toB64 } from './b64';
import { isFutureKey } from './pushId';
import type { PageStore, Snapshot, UpdateRec } from './store';

export interface ProviderOpts {
  /** Wait this long after typing before sending (ms). */
  flushMs?: number;
  /** Write a new snapshot after this many updates since the last one. */
  compactAfter?: number;
  /** Only the teacher, or the only editor present, compacts. */
  canCompact: () => boolean;
  /** The snapshot, if the caller already read it (saves a download). Omit to fetch it. */
  snapshot?: Snapshot | null;
  /** Called when the server refuses one of this tab's edits (they would otherwise be lost silently). */
  onError?: (e: unknown) => void;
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
  private connected = true;
  private offlineEdits = false;
  /** An edit was refused by the server; the next send must include everything the server may lack. */
  private needsResync = false;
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
    let snap = this.opts.snapshot !== undefined ? this.opts.snapshot : await this.store.getSnapshot();
    if (this.destroyed) return;
    if (snap) {
      try {
        Y.applyUpdate(this.doc, fromB64(snap.s), this);
      } catch (e) {
        console.warn('PenDown: unreadable snapshot, reading all updates instead', e);
        snap = null;
      }
    }
    // A snapshot pointing at a crafted far-future key would hide every later edit: read from the start instead.
    const startAt = snap?.upTo && !isFutureKey(snap.upTo) ? snap.upTo : null;
    if (startAt) this.lastKey = startAt;
    await new Promise<void>((resolve) => {
      this.unsubs.push(this.store.onUpdates(startAt, this.onRemote, resolve));
    });
    this.isReady = true;
    this.unsubs.push(this.store.onConnected(this.onConnected));
  }

  private onRemote = (recs: UpdateRec[]) => {
    Y.transact(
      this.doc,
      () => {
        for (const r of recs) {
          try {
            Y.applyUpdate(this.doc, fromB64(r.u), this);
          } catch (e) {
            console.warn('PenDown: skipped an unreadable update', e);
            continue;
          }
          if (r.key > this.lastKey && !isFutureKey(r.key)) this.lastKey = r.key;
        }
      },
      this,
    );
    this.sinceSnapshot += recs.length;
    this.maybeCompact();
  };

  private onLocalUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    if (!this.connected) this.offlineEdits = true;
    this.pending.push(update);
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.flushMs);
  };

  /** Sends anything typed but not yet sent (also used when the tab is being hidden). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending.length) return;
    this.touchLastEdit();
    if (this.needsResync) {
      // An earlier edit was refused: send everything the server may lack, not just the latest typing,
      // or other browsers could never place this tab's later edits.
      this.pending = [];
      void this.resync();
      return;
    }
    const merged = Y.mergeUpdates(this.pending);
    this.pending = [];
    this.store.pushUpdate(toB64(merged)).catch((e) => this.refused(e));
  }

  private touchLastEdit(): void {
    const now = Date.now();
    if (now - this.lastEditAt >= LAST_EDIT_EVERY_MS) {
      this.lastEditAt = now;
      void this.store.touchLastEdit().catch(() => {});
    }
  }

  private refused(e: unknown): void {
    this.needsResync = true;
    this.opts.onError?.(e);
  }

  /**
   * If an edit of this tab was refused (page locked, too large…), send everything the
   * server's newest snapshot doesn't have. Call it when the tab may edit again (e.g. the
   * page was unlocked); the next allowed edit does the same by itself.
   */
  async resync(): Promise<void> {
    if (!this.needsResync || this.destroyed) return;
    this.needsResync = false;
    await this.pushMissing();
  }

  /** Sends the part of this document that the server's snapshot doesn't hold (duplicates are harmless). */
  private async pushMissing(): Promise<void> {
    let sv: Uint8Array | undefined;
    try {
      const snap = await this.store.getSnapshot();
      sv = snap ? Y.encodeStateVectorFromUpdate(fromB64(snap.s)) : undefined;
    } catch {
      sv = undefined;
    }
    if (this.destroyed) return;
    const diff = Y.encodeStateAsUpdate(this.doc, sv);
    if (diff.length > EMPTY_UPDATE) await this.store.pushUpdate(toB64(diff)).catch((e) => this.refused(e));
  }

  /**
   * After coming back online with edits made while offline, send everything the
   * server's newest snapshot doesn't have. Covers offline edits whose keys sort
   * before that snapshot. Tabs that typed nothing offline (e.g. viewers) send nothing.
   */
  private onConnected = async (connected: boolean) => {
    this.connected = connected;
    if (!connected || !this.isReady || !this.offlineEdits) return;
    this.offlineEdits = false;
    await this.pushMissing();
  };

  private maybeCompact(): void {
    // Never during the initial load: the "only editor" check isn't reliable yet.
    if (!this.isReady || this.sinceSnapshot <= this.compactAfter || !this.lastKey || !this.opts.canCompact()) return;
    this.sinceSnapshot = 0;
    const s = toB64(Y.encodeStateAsUpdate(this.doc));
    this.store.writeSnapshot({ s, upTo: this.lastKey }).catch(() => {
      // someone else compacted, or we are offline: fine
    });
  }

  destroy(): void {
    this.flush();
    this.destroyed = true;
    this.doc.off('update', this.onLocalUpdate);
    for (const u of this.unsubs) u();
    this.unsubs = [];
  }
}
