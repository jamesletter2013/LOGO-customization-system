/** Canonical artwork records with a non-serialized facade for the active one. */
export const ARTWORK_FIELDS = Object.freeze([
  'logoData', 'logoName', 'logoRecognizedName', 'logoSource', 'textLogo', 'logoOriginalData',
  'logoEdit', 'logoNeedsCleanup', 'traceOptions', 'placement', 'viewPlacements',
  'appearanceMode', 'logoColorData', 'foodMotif', 'photoOriginalData', 'photoTransform',
]);

export const MAX_ARTWORKS = 24;
const LEGACY_SCHEMA = 'logo-workbench/1';
const PROJECT_SCHEMA = 'logo-workbench/2';
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Defaults are fresh on every call; explicit supplied field values are preserved. */
export function createArtwork(overrides = {}) {
  if (!isRecord(overrides)) throw new Error('图案配置无效');
  const supplied = structuredClone(overrides);
  const artwork = {
    id: globalThis.crypto.randomUUID(),
    groupId: null,
    logoData: null,
    logoName: '',
    logoRecognizedName: '',
    logoSource: 'image',
    textLogo: null,
    logoOriginalData: null,
    photoOriginalData: null,
    photoTransform: null,
    logoEdit: null,
    logoNeedsCleanup: false,
    appearanceMode: 'mono',
    logoColorData: null,
    foodMotif: null,
    traceOptions: { threshold: 200, invert: false, speckle: 0, maxSize: 2400 },
    placement: {
      widthMm: 40, heightMm: 10, x: 0, y: 0, rotation: 0,
      color: '#7b7b7b', opacity: .8, lockRatio: true, freePosition: true,
    },
    viewPlacements: {},
    ...supplied,
  };
  if (!validId(artwork.id)) throw new Error('图案编号无效');
  if (artwork.groupId != null && !validId(artwork.groupId)) throw new Error('图案组合编号无效');
  if (typeof artwork.logoRecognizedName !== 'string' || artwork.logoRecognizedName.length > 200) throw new Error('图案识别的LOGO名称格式无效或过长');
  return artwork;
}

/** Hydration normalizes selection; the first object is a safe runtime fallback. */
export function activeArtwork(project) {
  if (!Array.isArray(project?.objects)) return null;
  return project.objects.find(object => object.id === project.activeObjectId) || project.objects[0] || null;
}

/** Remove only untouched, unfinished image imports identical to a temporary background. */
export function removeTemporaryProductDuplicates(project, product, sourceImages = []) {
  if (!product?.temporary || !Array.isArray(project?.objects)) return [];
  const sources = new Set([product.image, ...sourceImages].filter(source => typeof source === 'string' && source.length));
  const removed = [];
  const objects = project.objects.filter(object => {
    const source = object.logoOriginalData || object.logoData;
    const untouched = ['logoEdit', 'photoOriginalData', 'photoTransform', 'foodMotif', 'textLogo', 'logoColorData'].every(field => object[field] == null);
    if (object.logoSource === 'image' && object.logoNeedsCleanup === true && untouched &&
        typeof source === 'string' && source === object.logoData && sources.has(source)) {
      removed.push(object);
      return false;
    }
    return true;
  });
  if (!removed.length) return removed;
  if (!objects.length) objects.push(createArtwork());
  project.objects = objects;
  if (!objects.some(object => object.id === project.activeObjectId)) {
    project.activeObjectId = [...objects].reverse().find(object => object.logoData)?.id || objects[0].id;
  }
  return removed;
}

/**
 * Make an independent editable record. Version 1 fields migrate unchanged into
 * one artwork. Only objects carry artwork state in JSON/structuredClone; the
 * familiar top-level properties are nonenumerable getters and setters.
 */
export function hydrateProject(input) {
  if (!isRecord(input) || ![LEGACY_SCHEMA, PROJECT_SCHEMA].includes(input.schema)) {
    throw new Error('这不是支持的工作台项目版本');
  }
  const record = structuredClone(input);
  if (record.schema === LEGACY_SCHEMA) {
    const legacy = {};
    for (const field of ARTWORK_FIELDS) {
      if (Object.hasOwn(record, field)) legacy[field] = record[field];
    }
    record.objects = [createArtwork(legacy)];
    record.activeObjectId = record.objects[0].id;
  } else {
    if (!Array.isArray(record.objects) || !record.objects.length || record.objects.length > MAX_ARTWORKS) {
      throw new Error(`项目需包含1到${MAX_ARTWORKS}个图案`);
    }
    const ids = new Set();
    for (const object of record.objects) {
      if (!isRecord(object) || !validId(object.id)) throw new Error('项目中的图案编号无效');
      if (ids.has(object.id)) throw new Error('项目中的图案编号重复');
      ids.add(object.id);
    }
    record.objects = record.objects.map(object => createArtwork(object));
    if (!ids.has(record.activeObjectId)) record.activeObjectId = record.objects[0].id;
  }
  record.schema = PROJECT_SCHEMA;
  for (const field of ARTWORK_FIELDS) {
    delete record[field];
    Object.defineProperty(record, field, {
      enumerable: false,
      configurable: true,
      get() { return activeArtwork(record)?.[field]; },
      set(value) {
        const object = activeArtwork(record);
        if (!object) throw new Error('项目没有可编辑的图案');
        object[field] = value;
      },
    });
  }
  return record;
}
