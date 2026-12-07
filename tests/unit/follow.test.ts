import { describe, expect, it } from 'vitest';
import { positionFor, scrollTargetFor } from '../../src/follow';

// Teacher's layout: five blocks, each 200 px tall, starting 100 px down the page.
const tops = [100, 300, 500, 700, 900];
const heights = [200, 200, 200, 200, 200];

describe('positionFor', () => {
  it('top of page', () => {
    expect(positionFor(tops, heights, 0)).toEqual({ i: 0, f: 0 });
  });
  it('middle of block 3', () => {
    expect(positionFor(tops, heights, 800)).toEqual({ i: 3, f: 0.5 });
  });
  it('start of a block', () => {
    expect(positionFor(tops, heights, 500)).toEqual({ i: 2, f: 0 });
  });
  it('past the last block stays in the last block', () => {
    expect(positionFor(tops, heights, 5000)).toEqual({ i: 4, f: 1 });
  });
  it('empty page', () => {
    expect(positionFor([], [], 300)).toEqual({ i: 0, f: 0 });
  });
});

describe('scrollTargetFor', () => {
  it('maps back for the same layout', () => {
    expect(scrollTargetFor({ i: 3, f: 0.5 }, tops, heights, 10000)).toBe(800);
  });
  it('top of page goes to the very top', () => {
    expect(scrollTargetFor({ i: 0, f: 0 }, tops, heights, 10000)).toBe(0);
  });
  it('different layout lands on the same block at the same fraction', () => {
    // Student: narrower screen, so blocks are taller and start lower.
    const sTops = [150, 550, 950, 1350, 1750];
    const sHeights = [400, 400, 400, 400, 400];
    expect(scrollTargetFor({ i: 3, f: 0.5 }, sTops, sHeights, 10000)).toBe(1550);
  });
  it('index past the last block (student has less content) goes to the end', () => {
    expect(scrollTargetFor({ i: 9, f: 0.2 }, tops, heights, 640)).toBe(640);
  });
  it('is kept within the page', () => {
    expect(scrollTargetFor({ i: 4, f: 1 }, tops, heights, 600)).toBe(600);
    expect(scrollTargetFor({ i: 0, f: 0.1 }, [-50], [100], 600)).toBe(0);
  });
  it('empty page', () => {
    expect(scrollTargetFor({ i: 2, f: 0.5 }, [], [], 300)).toBe(0);
  });
});
