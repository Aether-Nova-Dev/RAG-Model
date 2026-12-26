// Snow that gathers along the bottom of the page. This file only knows the shape of the snow
// (how high it is at every point); snowfall.tsx adds the flakes and draws it.
//
// The snow never fills the page: every point has its own limit, a wavy line around a normal
// height, and the closer the snow is to its limit the slower it grows, like snow that packs
// down under its own weight.

/** px between two points of the snow's surface. */
export const GROUND_STEP = 4;

export interface Ground {
  width: number;
  /** Snow height at every point, in px. */
  heights: Float32Array;
  /** The highest the snow may get at every point, in px. */
  limits: Float32Array;
}

/** A part of the page that must stay readable: the snow stays below `height` between left and right. */
export interface ClearZone {
  left: number;
  right: number;
  height: number;
}

const columnsFor = (width: number) => Math.max(2, Math.ceil(width / GROUND_STEP) + 1);

/** Soft wind drifts: between about 0.5 and 1, a little higher towards both sides. */
export function driftAt(x: number, width: number, phase: number): number {
  const waves =
    0.5 * Math.sin(x / 173 + phase) + 0.3 * Math.sin(x / 71 + phase * 2.3) + 0.2 * Math.sin(x / 31 + phase * 4.1);
  const side = Math.abs((x / Math.max(1, width)) * 2 - 1) ** 3;
  return Math.min(1, 0.68 + waves * 0.17 + side * 0.16);
}

/** How high the snow may get everywhere. Around text it dips down in a soft slope. */
export function groundLimits(width: number, max: number, phase: number, zones: ClearZone[] = []): Float32Array {
  const count = columnsFor(width);
  const limits = new Float32Array(count);
  const reach = 90; // px of slope beside the text
  for (let i = 0; i < count; i += 1) {
    const x = i * GROUND_STEP;
    let limit = max * driftAt(x, width, phase);
    for (const zone of zones) {
      const away = Math.max(zone.left - x, 0, x - zone.right);
      if (away >= reach) continue;
      const t = away / reach;
      const slope = t * t * (3 - 2 * t);
      const low = Math.max(0, zone.height);
      if (low < limit) limit = low + (limit - low) * slope;
    }
    limits[i] = limit;
  }
  return limits;
}

export function createGround(width: number, limits: Float32Array): Ground {
  return { width, heights: new Float32Array(limits.length), limits };
}

/** Keep the snow when the page gets another width or other limits. */
export function fitGround(ground: Ground, width: number, limits: Float32Array): void {
  if (limits.length !== ground.heights.length) {
    const old = ground.heights;
    const next = new Float32Array(limits.length);
    for (let i = 0; i < next.length; i += 1) next[i] = old[Math.min(old.length - 1, i)];
    ground.heights = next;
  }
  ground.width = width;
  ground.limits = limits;
}

export function groundHeightAt(ground: Ground, x: number): number {
  const at = Math.min(ground.heights.length - 1, Math.max(0, x / GROUND_STEP));
  const left = Math.floor(at);
  const right = Math.min(ground.heights.length - 1, left + 1);
  return ground.heights[left] + (ground.heights[right] - ground.heights[left]) * (at - left);
}

/** Snow lands at x: `amount` is the area in px², spread over `reach` px on both sides. */
export function addToGround(ground: Ground, x: number, amount: number, reach: number): void {
  const { heights, limits } = ground;
  const center = Math.round(x / GROUND_STEP);
  const span = Math.max(1, Math.round(reach / GROUND_STEP));
  const peak = amount / ((span + 1) * GROUND_STEP);
  for (let d = -span; d <= span; d += 1) {
    const i = center + d;
    if (i < 0 || i >= heights.length || limits[i] <= 0) continue;
    const room = 1 - heights[i] / limits[i];
    if (room <= 0) continue;
    const share = peak * (1 - Math.abs(d) / (span + 1));
    heights[i] = Math.min(limits[i], heights[i] + share * Math.min(1, room * 1.6));
  }
}

/** Steep steps slide down to their sides, and snow above its limit slowly sinks. */
export function settleGround(ground: Ground): void {
  const { heights, limits } = ground;
  for (let i = 1; i < heights.length - 1; i += 1) {
    const middle = (heights[i - 1] + heights[i + 1]) / 2;
    heights[i] += (middle - heights[i]) * 0.18;
  }
  heights[0] += (heights[1] - heights[0]) * 0.18;
  heights[heights.length - 1] += (heights[heights.length - 2] - heights[heights.length - 1]) * 0.18;
  for (let i = 0; i < heights.length; i += 1) {
    if (heights[i] > limits[i]) heights[i] += (limits[i] - heights[i]) * 0.12;
  }
}
