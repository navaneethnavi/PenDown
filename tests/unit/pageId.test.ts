import { describe, expect, it } from 'vitest';
import { isRandomId, parseHash } from '../../src/pageId';

describe('parseHash', () => {
  it('reads an old random page link', () => {
    expect(parseHash('#-P7VNPuW5BBd6XzdiqkP')).toEqual({ pageId: '-P7VNPuW5BBd6XzdiqkP', view: false });
  });
  it('reads the view flag after ?', () => {
    expect(parseHash('#python-class?view')).toEqual({ pageId: 'python-class', view: true });
  });
  it('removes every # like the old app', () => {
    expect(parseHash('##abc')).toEqual({ pageId: 'abc', view: false });
  });
  it('drops a trailing slash (Firebase did for the old app)', () => {
    expect(parseHash('#abc/')).toEqual({ pageId: 'abc', view: false });
  });
  it('treats an empty hash as no page', () => {
    expect(parseHash('#')).toEqual({ pageId: null, view: false });
    expect(parseHash('')).toEqual({ pageId: null, view: false });
  });
  it('rejects names over 64 characters', () => {
    expect(parseHash('#' + 'x'.repeat(65))).toEqual({ pageId: null, view: false });
  });
  it('keeps percent-encoding as in the address, like the old app', () => {
    expect(parseHash('#%2Dabc')).toEqual({ pageId: '%2Dabc', view: false });
  });
  it('keeps invalid percent-encoding as typed', () => {
    expect(parseHash('#abc%E0')).toEqual({ pageId: 'abc%E0', view: false });
  });
  it('ignores other query words', () => {
    expect(parseHash('#abc?foo')).toEqual({ pageId: 'abc', view: false });
  });
});

describe('isRandomId', () => {
  it('accepts a Firebase push ID', () => {
    expect(isRandomId('-P7VNPuW5BBd6XzdiqkP')).toBe(true);
  });
  it('rejects a custom name', () => {
    expect(isRandomId('python-class')).toBe(false);
  });
});
