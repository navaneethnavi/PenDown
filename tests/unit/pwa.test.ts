import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker, UPDATE_CHECK_MS, UPDATED_MSG } from '../../src/pwa';

function fakeSw(controller: object | null) {
  const target = new EventTarget();
  const reg = { update: vi.fn(() => Promise.resolve()) };
  const sw = Object.assign(target, {
    controller,
    register: vi.fn(() => Promise.resolve(reg)),
  });
  const change = (next: object) => {
    sw.controller = next;
    sw.dispatchEvent(new Event('controllerchange'));
  };
  return { sw: sw as unknown as ServiceWorkerContainer, reg, register: sw.register, change };
}

describe('registerServiceWorker', () => {
  it('does nothing without serviceWorker', async () => {
    const announce = vi.fn();
    await expect(registerServiceWorker({ sw: undefined, base: '/PenDown/', announce })).resolves.toBeUndefined();
    expect(announce).not.toHaveBeenCalled();
  });

  it('registers sw.js under base with scope base', async () => {
    const f = fakeSw(null);
    await registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce: vi.fn(), every: () => {} });
    expect(f.register).toHaveBeenCalledWith('/PenDown/sw.js', { scope: '/PenDown/' });
  });

  it('no notice on first install', async () => {
    const f = fakeSw(null);
    const announce = vi.fn();
    await registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce, every: () => {} });
    f.change({}); // clientsClaim on the very first visit
    expect(announce).not.toHaveBeenCalled();
  });

  it('announces once on update', async () => {
    const f = fakeSw({});
    const announce = vi.fn();
    await registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce, every: () => {} });
    f.change({});
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(UPDATED_MSG);
  });

  it('announces an update that arrives after a first install in the same visit', async () => {
    const f = fakeSw(null);
    const announce = vi.fn();
    await registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce, every: () => {} });
    f.change({}); // first install
    f.change({}); // a later deploy
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('checks for updates hourly', async () => {
    const f = fakeSw({});
    let tick: (() => void) | undefined;
    const every = vi.fn((fn: () => void) => (tick = fn));
    await registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce: vi.fn(), every });
    expect(every).toHaveBeenCalledWith(expect.any(Function), UPDATE_CHECK_MS);
    expect(UPDATE_CHECK_MS).toBe(3_600_000);
    tick!();
    expect(f.reg.update).toHaveBeenCalled();
  });

  it('a failed registration is logged, not thrown', async () => {
    const f = fakeSw(null);
    f.register.mockImplementation(() => Promise.reject(new Error('blocked')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(registerServiceWorker({ sw: f.sw, base: '/PenDown/', announce: vi.fn() })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('the notice is plain text', () => {
    expect(UPDATED_MSG).toBe('PenDown was updated — reload to get the new version.');
  });
});
