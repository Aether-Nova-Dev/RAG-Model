import { describe, expect, it } from 'vitest';
import { addToGround, createGround, fitGround, groundHeightAt, groundLimits, settleGround } from './snowGround';

const WIDTH = 1200;
const MAX = 40;

function snowFor(ground: ReturnType<typeof createGround>, flakes: number) {
  for (let i = 0; i < flakes; i += 1) {
    addToGround(ground, (i * 97) % WIDTH, 12, 16);
    if (i % 4 === 0) settleGround(ground);
  }
}

describe('snow on the ground', () => {
  it('starts empty and grows with time', () => {
    const ground = createGround(WIDTH, groundLimits(WIDTH, MAX, 1));
    expect(Math.max(...ground.heights)).toBe(0);
    snowFor(ground, 400);
    const early = groundHeightAt(ground, 600);
    snowFor(ground, 1600);
    expect(early).toBeGreaterThan(0);
    expect(groundHeightAt(ground, 600)).toBeGreaterThan(early);
  });

  it('stops at a normal height, however long it snows', () => {
    const ground = createGround(WIDTH, groundLimits(WIDTH, MAX, 1));
    snowFor(ground, 40000);
    expect(Math.max(...ground.heights)).toBeLessThanOrEqual(MAX);
    expect(Math.min(...ground.heights)).toBeGreaterThan(MAX * 0.3);
  });

  it('is uneven, like drifts of real snow', () => {
    const limits = groundLimits(WIDTH, MAX, 1);
    expect(Math.max(...limits) - Math.min(...limits)).toBeGreaterThan(MAX * 0.15);
  });

  it('stays below text at the bottom of the page', () => {
    const zone = { left: 400, right: 800, height: 8 };
    const ground = createGround(WIDTH, groundLimits(WIDTH, MAX, 1, [zone]));
    snowFor(ground, 40000);
    for (let x = zone.left; x <= zone.right; x += 20) expect(groundHeightAt(ground, x)).toBeLessThan(12);
    expect(groundHeightAt(ground, 100)).toBeGreaterThan(15);
  });

  it('keeps the snow when the page gets another width', () => {
    const ground = createGround(WIDTH, groundLimits(WIDTH, MAX, 1));
    snowFor(ground, 3000);
    const before = groundHeightAt(ground, 200);
    fitGround(ground, 800, groundLimits(800, MAX, 1));
    expect(groundHeightAt(ground, 200)).toBeCloseTo(before, 3);
  });

  it('melts away softly when its limit goes to zero', () => {
    const ground = createGround(WIDTH, groundLimits(WIDTH, MAX, 1));
    snowFor(ground, 3000);
    fitGround(ground, WIDTH, groundLimits(WIDTH, 0, 1));
    settleGround(ground);
    expect(groundHeightAt(ground, 200)).toBeGreaterThan(1);
    for (let i = 0; i < 90; i += 1) settleGround(ground);
    expect(groundHeightAt(ground, 200)).toBeLessThan(0.1);
  });
});
