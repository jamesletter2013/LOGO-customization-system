import test from 'node:test';
import assert from 'node:assert/strict';
import { extractLogoPixels, suggestLogoBackgroundSettings, colorizeLogoMask, CutoutError } from '../web/cutout-core.js';
import { traceRaster, toHPGL, toSVG } from '../web/trace-core.js';

function image(width, height, draw) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(draw(x, y), (y * width + x) * 4);
  return { width, height, data };
}
const alpha = (bitmap, x, y) => bitmap.data[(y * bitmap.width + x) * 4 + 3];
const rgba = (bitmap, x, y) => Array.from(bitmap.data.slice((y * bitmap.width + x) * 4, (y * bitmap.width + x + 1) * 4));

test('explicit background removal keeps both red and white ink on a noisy dark base and leaves genuine dark counters open', () => {
  const source = image(30, 20, (x, y) => {
    if (x >= 4 && x < 12 && y >= 4 && y < 16 && !(x >= 7 && x < 9 && y >= 8 && y < 12)) return [175, 25, 30, 255];
    if (x >= 19 && x < 25 && y >= 4 && y < 16) return [245, 245, 245, 255];
    const noise = (x * 3 + y * 7) % 9;
    return [18 + noise, 20 + noise, 22 + noise, 255];
  });
  const before = source.data.slice(), settings = suggestLogoBackgroundSettings(source, { alphaThreshold: 128 });
  assert.equal(settings.mode, 'background');
  assert.ok(settings.color.every(value => value >= 18 && value <= 30));
  assert.ok(settings.tolerance >= 24 && settings.tolerance <= 80);
  const mask = extractLogoPixels(source, { ...settings, edgeRefinement: 'fine' }), color = colorizeLogoMask(source, mask);
  for (const [x, y] of [[5, 6], [20, 6]]) assert.equal(alpha(mask, x, y), 255);
  for (const [x, y] of [[0, 0], [7, 9], [15, 10], [29, 19]]) assert.equal(alpha(mask, x, y), 0);
  assert.deepEqual(rgba(color, 5, 6), [175, 25, 30, 255]);
  assert.deepEqual(rgba(color, 20, 6), [245, 245, 245, 255]);
  assert.deepEqual(source.data, before);
});

test('background suggestions sample the current crop and retain transparent white ink without letting an isolated transparent pixel preserve an opaque base', () => {
  const source = image(16, 12, (x, y) => x < 3 || x >= 13 || y < 2 || y >= 10 ? [255, 255, 255, 255]
    : x >= 6 && x < 10 && y >= 5 && y < 8 ? [220, 30, 30, 255] : [15, 16, 17, 255]);
  const options = { crop: { x: 3, y: 2, width: 10, height: 8 }, alphaThreshold: 128 }, original = structuredClone(options);
  assert.deepEqual(suggestLogoBackgroundSettings(source, options).color, [15, 16, 17]);
  assert.deepEqual(options, original);
  const transparent = image(10, 10, (x, y) => x >= 3 && x < 7 && y >= 3 && y < 7 ? [255, 255, 255, 255] : [50, 0, 30, 0]);
  assert.deepEqual(suggestLogoBackgroundSettings(transparent), { mode: 'alpha' });
  assert.equal(alpha(extractLogoPixels(transparent, suggestLogoBackgroundSettings(transparent)), 4, 4), 255);
  source.data[3] = 0;
  assert.equal(suggestLogoBackgroundSettings(source).mode, 'background');
  for (const options of [null, [], { alphaThreshold: 0 }, { crop: { x: 40, y: 40, width: 2, height: 2 } }]) {
    assert.throws(() => suggestLogoBackgroundSettings(source, options), error => error instanceof CutoutError);
  }
});

test('concave polygon clearing uses even-odd pixel-centre coverage rather than its bounding rectangle', () => {
  const source = image(8, 8, () => [0, 0, 0, 255]);
  const points = [[1, 1], [6, 1], [6, 3], [3, 3], [3, 6], [1, 6]];
  const mask = extractLogoPixels(source, { mode: 'alpha', manualStrokes: [{ shape: 'polygon', mode: 'erase', points }] });
  assert.equal(mask.foregroundCount, 48);
  for (const [x, y] of [[1, 1], [5, 2], [2, 5]]) assert.equal(alpha(mask, x, y), 0);
  for (const [x, y] of [[4, 4], [6, 1], [0, 0]]) assert.equal(alpha(mask, x, y), 255);
});

test('polygon holes survive production tracing and exports and cannot contain white or inspection-green filler', () => {
  const source = image(16, 16, () => [230, 20, 30, 255]);
  const mask = extractLogoPixels(source, { mode: 'alpha', manualStrokes: [{ shape: 'polygon', mode: 'erase', points: [[4, 4], [12, 4], [8, 12]] }] });
  const colored = colorizeLogoMask(source, mask), trace = traceRaster(mask, { speckle: 0 });
  assert.equal(trace.stats.holes, 1);
  assert.equal(trace.stats.paths, 2);
  assert.equal(alpha(mask, 8, 6), 0);
  assert.deepEqual(rgba(mask, 8, 6), [0, 0, 0, 0]);
  assert.deepEqual(rgba(colored, 8, 6), [0, 0, 0, 0]);
  assert.match(toSVG(trace, { widthMm: 40 }), /fill-rule="evenodd"/);
  const production = toHPGL(trace, { widthMm: 40 });
  assert.match(production.text, /PD/);
  assert.equal(production.paths, 2);
});

test('polygon recipes retain fractional original coordinates, crop clipping, later brush repairs and exact JSON reconstruction', () => {
  const source = image(12, 10, () => [40, 130, 220, 255]);
  const recipe = { mode: 'alpha', crop: { x: 3, y: 2, width: 6, height: 6 }, manualStrokes: [
    { shape: 'polygon', mode: 'erase', points: [[-5.25, 3.25], [7.25, 3.25], [7.25, 6.75], [-5.25, 6.75]] },
    { mode: 'add', radius: .25, points: [[5.5, 4.5]] },
  ] }, before = structuredClone(recipe);
  const mask = extractLogoPixels(source, recipe), reopened = extractLogoPixels(source, JSON.parse(JSON.stringify(recipe)));
  assert.equal(alpha(mask, 1, 2), 0);
  assert.equal(alpha(mask, 2, 2), 255);
  assert.equal(alpha(mask, 4, 2), 255);
  assert.equal(alpha(mask, 1, 5), 255);
  assert.deepEqual(reopened.data, mask.data);
  const expanded = extractLogoPixels(source, { ...recipe, crop: { x: 0, y: 0, width: 12, height: 10 } });
  for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) assert.equal(alpha(expanded, x + 3, y + 2), alpha(mask, x, y));
  const colored = colorizeLogoMask(source, mask, { crop: recipe.crop });
  for (let i = 3; i < mask.data.length; i += 4) assert.equal(colored.data[i], mask.data[i]);
  assert.deepEqual(recipe, before);
});

test('polygon validation rejects malformed or oversized persisted geometry before rasterization', () => {
  const source = image(4, 4, () => [0, 0, 0, 255]), valid = { shape: 'polygon', mode: 'erase', points: [[0, 0], [3, 0], [0, 3]] };
  for (const edit of [{ ...valid, mode: 'add' }, { ...valid, points: [] }, { ...valid, points: [[0, 0], [1, 1]] },
    { ...valid, points: [[NaN, 0], [3, 0], [0, 3]] }, { ...valid, points: [[0, 0], [Infinity, 0], [0, 3]] },
    { ...valid, points: [[0, 0], [3, 0, 1], [0, 3]] }, { ...valid, points: Array(513).fill([0, 0]) }]) {
    assert.throws(() => extractLogoPixels(source, { manualStrokes: [edit] }), error => error instanceof CutoutError && error.code === 'INVALID_STROKES');
  }
  assert.throws(() => extractLogoPixels(source, { manualStrokes: Array(196).fill({ ...valid, points: Array(512).fill([0, 0]) }) }), /点数过多/);
  assert.equal(extractLogoPixels(source, { mode: 'alpha', manualStrokes: [{ ...valid, points: [[0, 0], [0, 0], [0, 0]] }] }).foregroundCount, 16);
});
