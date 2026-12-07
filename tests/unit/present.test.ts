import { afterEach, describe, expect, it, vi } from 'vitest';
import { enterPresentation, exitPresentation, isPresenting } from '../../src/ui/present';

afterEach(() => {
  exitPresentation();
  document.body.className = '';
  vi.restoreAllMocks();
});

const exitButton = () => document.querySelector<HTMLButtonElement>('button.present-exit');

describe('presentation mode', () => {
  it('enter adds the class and an Exit button', () => {
    enterPresentation();
    expect(isPresenting()).toBe(true);
    expect(document.body.classList.contains('presenting')).toBe(true);
    expect(exitButton()?.textContent).toBe('Exit');
  });

  it('Esc exits', () => {
    enterPresentation();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(isPresenting()).toBe(false);
  });

  it('the Exit button exits and is removed', () => {
    enterPresentation();
    exitButton()!.click();
    expect(isPresenting()).toBe(false);
    expect(document.body.classList.contains('presenting')).toBe(false);
    expect(exitButton()).toBeNull();
  });

  it('asks for full screen when the browser can do it', () => {
    const req = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document.documentElement, 'requestFullscreen', { value: req, configurable: true });
    enterPresentation();
    expect(req).toHaveBeenCalled();
  });

  it('still enters when full screen is missing or refused', () => {
    Object.defineProperty(document.documentElement, 'requestFullscreen', { value: undefined, configurable: true });
    enterPresentation();
    expect(isPresenting()).toBe(true);
    exitPresentation();
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      value: vi.fn().mockRejectedValue(new Error('denied')),
      configurable: true,
    });
    enterPresentation();
    expect(isPresenting()).toBe(true);
  });

  it('entering twice keeps one Exit button', () => {
    enterPresentation();
    enterPresentation();
    expect(document.querySelectorAll('button.present-exit')).toHaveLength(1);
  });
});
