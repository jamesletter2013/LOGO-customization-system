/** Deterministic connectivity and edge filters. No semantic recognition. */
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function morphology(input, width, height, radius, erode) {
  if (!radius) return input.slice();
  const horizontal = new Uint8Array(input.length), output = new Uint8Array(input.length), size = radius * 2 + 1;
  const selected = sum => erode ? Number(sum === size) : Number(sum > 0);
  for (let y = 0; y < height; y++) {
    const row = y * width; let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += input[row + clamp(k, 0, width - 1)];
    for (let x = 0; x < width; x++) {
      horizontal[row + x] = selected(sum);
      sum += input[row + Math.min(width - 1, x + radius + 1)] - input[row + Math.max(0, x - radius)];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += horizontal[clamp(k, 0, height - 1) * width + x];
    for (let y = 0; y < height; y++) {
      output[y * width + x] = selected(sum);
      sum += horizontal[Math.min(height - 1, y + radius + 1) * width + x] - horizontal[Math.max(0, y - radius) * width + x];
    }
  }
  return output;
}

/** Gap repair modifies only the flood barrier; no repaired line is painted. */
export function cartoonContourMask(image, crop, foreground, {
  blackDistance = 110, gap = 3, alphaThreshold = 128,
} = {}) {
  const { width, height } = crop, count = width * height;
  const black = new Uint8Array(count), outside = new Uint8Array(count), queue = new Int32Array(count);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = ((y + crop.top) * image.width + x + crop.left) * 4;
    black[y * width + x] = Number(image.data[at + 3] >= alphaThreshold &&
      Math.hypot(image.data[at], image.data[at + 1], image.data[at + 2]) <= blackDistance);
  }
  const gapPixels = gap > 0 ? Math.min(16, Math.max(1, Math.round(gap * Math.min(width, height) / 440))) : 0;
  const barrier = gapPixels ? morphology(morphology(black, width, height, gapPixels, false), width, height, gapPixels, true) : black;
  let head = 0, tail = 0;
  const add = i => { if (!barrier[i] && !outside[i]) { outside[i] = 1; queue[tail++] = i; } };
  for (let x = 0; x < width; x++) { add(x); if (height > 1) add((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { add(y * width); if (width > 1) add(y * width + width - 1); }
  while (head < tail) {
    const i = queue[head++], x = i % width;
    if (x) add(i - 1); if (x + 1 < width) add(i + 1);
    if (i >= width) add(i - width); if (i + width < count) add(i + width);
  }
  const data = new Uint8ClampedArray(count * 4), enclosedColor = new Uint8Array(count);
  let blackPixels = 0, foregroundPixels = 0, removedPixels = 0, enclosedColorPixels = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, alpha = foreground[i * 4 + 3];
    if (alpha && (outside[i] || black[i])) data[i * 4 + 3] = alpha;
    blackPixels += black[i]; foregroundPixels += Number(alpha >= 128);
    if (alpha >= 128 && !data[i * 4 + 3]) {
      removedPixels++;
      const at = ((y + crop.top) * image.width + x + crop.left) * 4;
      const maximum = Math.max(image.data[at], image.data[at + 1], image.data[at + 2]);
      const chroma = maximum - Math.min(image.data[at], image.data[at + 1], image.data[at + 2]);
      if (chroma >= 24 && chroma / Math.max(maximum, 1) >= .12) { enclosedColor[i] = 1; enclosedColorPixels++; }
    }
  }
  let maxEnclosedColorRegion = 0;
  for (let start = 0; start < count; start++) if (enclosedColor[start]) {
    head = 0; tail = 1; queue[0] = start; enclosedColor[start] = 0;
    while (head < tail) {
      const i = queue[head++], x = i % width;
      for (const j of [x ? i - 1 : -1, x + 1 < width ? i + 1 : -1, i >= width ? i - width : -1, i + width < count ? i + width : -1]) {
        if (j >= 0 && enclosedColor[j]) { enclosedColor[j] = 0; queue[tail++] = j; }
      }
    }
    maxEnclosedColorRegion = Math.max(maxEnclosedColorRegion, tail);
  }
  const enclosedColorFraction = enclosedColorPixels / Math.max(1, foregroundPixels);
  const suggested = blackPixels >= Math.max(24, count * .001) &&
    enclosedColorPixels >= Math.max(96, foregroundPixels * .03) && maxEnclosedColorRegion >= Math.max(64, foregroundPixels * .01);
  return { data, evidence: { blackPixels, foregroundPixels, removedPixels, enclosedColorPixels,
    enclosedColorFraction, maxEnclosedColorRegion, gapPixels, suggested,
    reason: suggested ? '检测到黑线围住的大块彩色填充；请核对黑边文字与有意开口。' : '未检测到足够的黑线封闭彩色填充，不自动使用卡通轮廓。' } };
}

function smooth(input, width, height) {
  const horizontal = new Float32Array(input.length), output = new Float32Array(input.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * width + x;
    horizontal[at] = (input[y * width + Math.max(0, x - 1)] + 2 * input[at] + input[y * width + Math.min(width - 1, x + 1)]) / 4;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * width + x;
    output[at] = (horizontal[Math.max(0, y - 1) * width + x] + 2 * horizontal[at] + horizontal[Math.min(height - 1, y + 1) * width + x]) / 4;
  }
  return output;
}

/** Gaussian noise suppression, Sobel gradients, nonmaximum suppression and
 * 8-neighbour hysteresis. Output follows observed edges, never guessed shapes.
 */
export function photoOutlineMask(image, crop, {
  threshold = 32, smoothing = 1, lowRatio = .4, alphaThreshold = 128,
} = {}) {
  const { width, height } = crop, count = width * height;
  let gray = new Float32Array(count);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = ((y + crop.top) * image.width + x + crop.left) * 4, alpha = image.data[at + 3] / 255;
    gray[y * width + x] = image.data[at + 3] < alphaThreshold ? 255 :
      (image.data[at] * .2126 + image.data[at + 1] * .7152 + image.data[at + 2] * .0722) * alpha + 255 * (1 - alpha);
  }
  for (let pass = 0; pass < smoothing; pass++) gray = smooth(gray, width, height);
  const magnitude = new Float32Array(count), direction = new Uint8Array(count);
  const value = (x, y) => gray[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const gx = -value(x - 1, y - 1) + value(x + 1, y - 1) - 2 * value(x - 1, y) + 2 * value(x + 1, y) - value(x - 1, y + 1) + value(x + 1, y + 1);
    const gy = -value(x - 1, y - 1) - 2 * value(x, y - 1) - value(x + 1, y - 1) + value(x - 1, y + 1) + 2 * value(x, y + 1) + value(x + 1, y + 1);
    const i = y * width + x, ax = Math.abs(gx), ay = Math.abs(gy);
    magnitude[i] = Math.min(255, Math.hypot(gx, gy) / 4);
    direction[i] = ay <= ax * .41421356 ? 0 : ay >= ax * 2.41421356 ? 2 : gx * gy >= 0 ? 1 : 3;
  }
  const thin = new Float32Array(count), offsets = [[-1, 0, 1, 0], [-1, -1, 1, 1], [0, -1, 0, 1], [-1, 1, 1, -1]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, [ax, ay, bx, by] = offsets[direction[i]], m = magnitude[i];
    const a = magnitude[clamp(y + ay, 0, height - 1) * width + clamp(x + ax, 0, width - 1)];
    const b = magnitude[clamp(y + by, 0, height - 1) * width + clamp(x + bx, 0, width - 1)];
    if (m > 0 && m >= a && m > b) thin[i] = m;
  }
  const data = new Uint8ClampedArray(count * 4), marked = new Uint8Array(count), queue = new Int32Array(count);
  let head = 0, tail = 0;
  const sourceAlpha = i => image.data[((crop.top + Math.floor(i / width)) * image.width + crop.left + i % width) * 4 + 3];
  for (let i = 0; i < count; i++) if (thin[i] >= threshold && sourceAlpha(i) >= alphaThreshold) { marked[i] = 1; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], x = i % width, y = Math.floor(i / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const j = i + dy * width + dx;
      if (!marked[j] && thin[j] >= threshold * lowRatio && sourceAlpha(j) >= alphaThreshold) { marked[j] = 1; queue[tail++] = j; }
    }
  }
  // The production tracer uses four-connected filled pixels. Connect an
  // observed diagonal edge through its stronger Sobel-supported neighbour,
  // rather than leaving one diagonal chain as many isolated micro-shapes.
  // No long gap is closed and no pixel without gradient evidence is added.
  const join = (a, b) => {
    const i = magnitude[a] >= magnitude[b] ? a : b;
    if (magnitude[i] >= threshold * lowRatio && sourceAlpha(i) >= alphaThreshold) marked[i] = 1;
  };
  for (let y = 0; y + 1 < height; y++) for (let x = 0; x + 1 < width; x++) {
    const a = y * width + x, b = a + 1, c = a + width, d = c + 1;
    if (marked[a] && marked[d] && !marked[b] && !marked[c]) join(b, c);
    else if (marked[b] && marked[c] && !marked[a] && !marked[d]) join(a, d);
  }
  for (let i = 0; i < count; i++) if (marked[i]) data[i * 4 + 3] = sourceAlpha(i);
  return data;
}
