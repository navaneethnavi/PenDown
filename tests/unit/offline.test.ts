import { describe, expect, it, vi } from 'vitest';
import { holdIfOffline, OFFLINE_MSG } from '../../src/offline';

function env(online: boolean) {
  let onOnline: (() => void) | undefined;
  const e = {
    online,
    show: vi.fn(),
    onOnline: vi.fn((fn: () => void) => (onOnline = fn)),
    reload: vi.fn(),
  };
  return { e, goOnline: () => onOnline?.() };
}

describe('holdIfOffline', () => {
  it('online: carries on, shows nothing', () => {
    const { e } = env(true);
    expect(holdIfOffline(e)).toBe(false);
    expect(e.show).not.toHaveBeenCalled();
    expect(e.onOnline).not.toHaveBeenCalled();
  });

  it('offline: holds and says the page needs a connection', () => {
    const { e } = env(false);
    expect(holdIfOffline(e)).toBe(true);
    expect(e.show).toHaveBeenCalledWith(OFFLINE_MSG);
    expect(OFFLINE_MSG).toBe(
      "You're offline. This page needs an internet connection — it will open by itself when you're back online.",
    );
    expect(e.reload).not.toHaveBeenCalled();
  });

  it('reloads on online', () => {
    const { e, goOnline } = env(false);
    holdIfOffline(e);
    goOnline();
    expect(e.reload).toHaveBeenCalledTimes(1);
  });
});
