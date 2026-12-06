const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** Initial sizing only; the caller owns position, rotation and existing layouts. */
export function initialLogoPlacement(product, image, bounds, options = {}) {
  if (!record(product) || !record(image) || !record(bounds) || !record(options)) {
    throw new Error('请提供有效的产品、照片和 LOGO 尺寸');
  }
  const {uniformPreview = true} = options;
  if (typeof uniformPreview !== 'boolean') throw new Error('预览比例设置无效');
  if (product.calibrated !== undefined && typeof product.calibrated !== 'boolean') throw new Error('产品标定状态无效');
  const W = image.naturalWidth ?? image.width, H = image.naturalHeight ?? image.height;
  if (![W, H, bounds.width, bounds.height, product.maxWidthMm, product.maxHeightMm].every(positive)) {
    throw new Error('产品、照片和 LOGO 的宽高必须为有效正数');
  }
  const area = product.area;
  if (!record(area) || ![area.x, area.y].every(finite) || ![area.width, area.height].every(positive) ||
      area.x < 0 || area.y < 0 || area.x + area.width > 1.001 || area.y + area.height > 1.001) {
    throw new Error('产品参考区域必须在照片范围内');
  }
  const rotation = area.rotationDeg ?? 0;
  if (!finite(rotation)) throw new Error('产品参考区域角度无效');
  const defaultWidth = product.defaultWidthMm;
  if (defaultWidth != null && defaultWidth !== 0 && !positive(defaultWidth)) throw new Error('产品默认宽度必须为有效正数');
  const ratio = bounds.height / bounds.width;
  if (!positive(ratio)) throw new Error('LOGO 宽高比例无效');
  if (product.calibrated === true || !uniformPreview) {
    const width = Math.min(defaultWidth || product.maxWidthMm * .7,
      product.maxWidthMm * .9, product.maxHeightMm * .8 / ratio);
    const widthMm = Math.max(.2, width), heightMm = width * ratio;
    if (![widthMm, heightMm].every(positive)) throw new Error('LOGO 初始尺寸超出有效范围');
    return {widthMm, heightMm};
  }

  // A thin unmeasured reference area must not reduce every round logo to the
  // arbitrary millimetre height in that template. Keep a readable visual frame.
  const frameWidth = clamp(area.width * W * .65, W * .1, W * .35);
  const frameHeight = clamp(area.height * H * .65, H * .1, H * .35);
  let widthPx = Math.min(frameWidth, frameHeight / ratio), heightPx = widthPx * ratio;
  const angle = (rotation % 360) * Math.PI / 180, c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const rotatedWidth = widthPx * c + heightPx * s, rotatedHeight = widthPx * s + heightPx * c;
  const fit = Math.min(1, W * .65 / rotatedWidth, H * .65 / rotatedHeight);
  widthPx *= fit; heightPx *= fit;
  // One scale preserves the same aspect in the photo and in flat production
  // output. The caller uses this marker only for new, uncalibrated previews.
  const scaleX = area.width * W / product.maxWidthMm;
  const widthMm = widthPx / scaleX, heightMm = heightPx / scaleX;
  if (![widthMm, heightMm, scaleX].every(positive)) throw new Error('LOGO 初始尺寸超出有效范围');
  return {widthMm, heightMm, previewScaleMode: 'uniform-v1'};
}
