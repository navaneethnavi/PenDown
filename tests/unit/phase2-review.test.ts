// Tests for the Phase 2 final-review findings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { MemoryServer, MemoryStore } from '../../src/sync/store';
import { YProvider, type ProviderOpts } from '../../src/sync/provider';
import { decidePoll } from '../../src/sync/pollStore';
import { signInErrorMessage } from '../../src/auth/auth';

const text = (d: Y.Doc) => d.getText('t').toString();
const type = (d: Y.Doc, s: string) => d.getText('t').insert(d.getText('t').length, s);

function client(server: MemoryServer, opts: Partial<ProviderOpts> = {}) {
  const doc = new Y.Doc();
  const store = new MemoryStore(server);
  const provider = new YProvider(doc, store, { canCompact: () => false, ...opts });
  return { doc, store, provider };
}

describe('[critical] edits refused by a lock are not lost after unlock', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('the next allowed edit carries the refused one with it', async () => {
    const server = new MemoryServer();
    const onError = vi.fn();
    const student = client(server, { onError });
    const other = client(server);
    await Promise.all([student.provider.ready, other.provider.ready]);

    server.refusePushes = true; // the teacher locked the page
    type(student.doc, 'X');
    await vi.advanceTimersByTimeAsync(250);
    expect(onError).toHaveBeenCalled();

    server.refusePushes = false; // unlocked again
    type(student.doc, 'Y');
    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(10);
    expect(text(other.doc)).toBe('XY');
  });

  it('resync() sends refused edits even if the student types nothing more', async () => {
    const server = new MemoryServer();
    const student = client(server, { onError: () => {} });
    const other = client(server);
    await Promise.all([student.provider.ready, other.provider.ready]);

    server.refusePushes = true;
    type(student.doc, 'X');
    await vi.advanceTimersByTimeAsync(250);
    server.refusePushes = false;
    await student.provider.resync();
    await vi.advanceTimersByTimeAsync(10);
    expect(text(other.doc)).toBe('X');
  });

  it('resync() does nothing when nothing was refused', async () => {
    const server = new MemoryServer();
    const a = client(server);
    await a.provider.ready;
    const before = server.pushCount;
    await a.provider.resync();
    expect(server.pushCount).toBe(before);
  });
});

describe('[minor] the large-class check cannot hold up page load', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gives up after 3 seconds on a stalled network and uses the live connection', async () => {
    const stalled = (() => new Promise(() => {})) as unknown as typeof fetch;
    const p = decidePoll('https://x.firebaseio.com', 'p', false, stalled);
    await vi.advanceTimersByTimeAsync(3100);
    await expect(p).resolves.toEqual({ poll: false, meta: { owner: null, locked: false } });
  });
});

describe('[important] blocked pop-up message', () => {
  it('suggests simply tapping again', () => {
    expect(signInErrorMessage('auth/popup-blocked')).toBe(
      'Your browser blocked the sign-in window. Tap Teacher sign-in again; if it is still blocked, allow pop-ups for this site.',
    );
  });
});
