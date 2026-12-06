import {traceRaster,toHPGL} from './trace-core.js?v=dfc1f7754bc4';
import {curveTrace,validateArc,validateArcGlyphs} from './arc-core.js?v=70311a22f322';
import {projectGlyphArcPreview} from './arc-preview-core.js?v=8489f52616a6';
import {validateSurfacePreview,warpSurfaceRing,surfaceBounds} from './preview-core.js?v=522770b10c41';
import {getColorArtworkImage} from './color-artwork.js?v=4360f05d6d0b';
import {getFoodMotifAssetTrace} from './food-motif-artwork.js?v=7dcf8aed1a02';
import {hydrateProject} from './project-artwork.js?v=0d5ee06af4e5';
import {composeArtwork} from './artwork-core.js?v=27676ed499f0';
import {logoPltFilename,isGeneratedLogoName,suggestedLogoName} from './order-core.js?v=8ba3bd23826b';

const imageData = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);

function catalogImage(value) {
  return typeof value === 'string' && !value.includes('..') &&
    /^(?:\.\/)?assets\/products\/(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp)$/i.test(value);
}

function canvasFor(width,height) {
  const canvas = globalThis.document?.createElement('canvas');
  if (!canvas) throw new Error('客户缩略图需要 Canvas 支持。');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d',{willReadFrequently:true});
  if (!context) throw new Error('无法创建客户缩略图画布。');
  return {canvas,context};
}

function sizeOf(image) {
  const width = image?.naturalWidth ?? image?.width, height = image?.naturalHeight ?? image?.height;
  if (![width,height].every(value => Number.isSafeInteger(value) && value > 0) || width * height > 40_000_000) {
    throw new Error('客户缩略图图片未加载或尺寸过大。');
  }
  return {width,height};
}

function rasterFor(image) {
  const size = sizeOf(image), scale = Math.min(1,2400 / Math.max(size.width,size.height));
  const result = canvasFor(Math.max(1,Math.round(size.width * scale)),Math.max(1,Math.round(size.height * scale)));
  result.context.clearRect(0,0,result.canvas.width,result.canvas.height);
  result.context.drawImage(image,0,0,result.canvas.width,result.canvas.height);
  return result;
}

function geometry(product,size,placement) {
  const a = product.area, W = size.width, H = size.height;
  const aw = a.width * W, ah = a.height * H, base = (a.rotationDeg || 0) * Math.PI / 180;
  const px = placement.x / product.maxWidthMm * aw, py = placement.y / product.maxHeightMm * ah;
  return {W,H,area:{cx:(a.x+a.width/2)*W,cy:(a.y+a.height/2)*H,width:aw,height:ah,angle:base},
    cx:(a.x+a.width/2)*W+px*Math.cos(base)-py*Math.sin(base),
    cy:(a.y+a.height/2)*H+px*Math.sin(base)+py*Math.cos(base),
    width:placement.widthMm/product.maxWidthMm*aw,
    height:placement.previewScaleMode==='uniform-v1'&&product.calibrated!==true?placement.heightMm/product.maxWidthMm*aw:placement.heightMm/product.maxHeightMm*ah,
    angle:base+placement.rotation*Math.PI/180};
}

// Match the confirmed-photo drawLogo path, including its glyph projection and
// even-odd color clipping. No editor selection, zoom or current project is read.
function drawArtwork(context,entry,product,size) {
  const {object,sourceTrace,colorImage} = entry, placement = object.placement;
  let trace = entry.trace, g = geometry(product,size,placement);
  if (object.logoSource === 'text' && validateArc(placement.arc)?.mode === 'glyphs' && !placement.surfacePreview?.enabled) {
    const preview = projectGlyphArcPreview(sourceTrace,trace,placement.arc,object.textLogo?.arcGlyphs,g);
    trace = preview.trace; g = preview.geometry;
  }
  const surface = validateSurfacePreview(placement.surfacePreview), colored = object.appearanceMode === 'color' && object.logoSource !== 'text';
  context.save();
  try {
    context.translate(g.cx,g.cy); context.rotate(g.angle);
    if (!surface?.enabled) {
      context.scale(g.width/trace.bounds.width,g.height/trace.bounds.height);
      context.translate(-trace.bounds.minX-trace.bounds.width/2,-trace.bounds.minY-trace.bounds.height/2);
    }
    if (colored) context.globalCompositeOperation = 'source-over';
    else if (surface?.enabled) context.globalCompositeOperation = 'multiply';
    context.globalAlpha = placement.opacity; context.fillStyle = placement.color; context.beginPath();
    for (const ring of trace.rings) {
      if (ring.length < 3) continue;
      const points = surface?.enabled ? warpSurfaceRing(ring,trace.bounds,surface).map(([u,v]) => [u*g.width,v*g.height]) : ring;
      context.moveTo(...points[0]);
      for (let index=1;index<points.length;index++) context.lineTo(...points[index]);
      context.closePath();
    }
    if (colored) {
      const bitmap = getColorArtworkImage(colorImage,sourceTrace,trace,placement), sx = surface?.enabled ? g.width : 1, sy = surface?.enabled ? g.height : 1;
      context.clip('evenodd'); context.drawImage(bitmap.image,bitmap.x*sx,bitmap.y*sy,bitmap.width*sx,bitmap.height*sy);
    } else context.fill('evenodd');
  } finally { context.restore(); }
}

function validateProduct(product) {
  const a = product.area;
  if (!a || !['x','y','width','height'].every(key => finite(a[key])) || a.width <= 0 || a.height <= 0 ||
      a.x < 0 || a.y < 0 || a.x+a.width > 1.001 || a.y+a.height > 1.001 ||
      a.rotationDeg != null && !finite(a.rotationDeg) ||
      ![product.maxWidthMm,product.maxHeightMm].every(value => finite(value) && value > 0 && value <= 1000)) {
    throw new Error('客户缩略图的产品标定快照无效。');
  }
}

async function frozenArtwork(snapshot,product,loadImage) {
  validateProduct(product);
  const objects = snapshot.objects.filter(object => object.logoData);
  if (!objects.length) return null;
  const productImage = await loadImage(product.image), size = sizeOf(productImage), entries = [];
  for (const object of objects) {
    const placement = object.placement;
    if (object.logoNeedsCleanup || !imageData(object.logoData) || !placement ||
        !['widthMm','heightMm','x','y','rotation','opacity'].every(key => finite(placement[key])) ||
        placement.widthMm <= 0 || placement.heightMm <= 0 || placement.opacity < 0 || placement.opacity > 1 ||
        !/^#[0-9a-f]{6}$/i.test(placement.color) || !['mono','color'].includes(object.appearanceMode)) {
      throw new Error('客户缩略图的图案快照无效。');
    }
    const arc = validateArc(placement.arc);
    validateSurfacePreview(placement.surfacePreview);
    if (arc?.mode === 'glyphs') {
      if (object.logoSource !== 'text') throw new Error('逐字弧形快照不是文字。');
      validateArcGlyphs(object.textLogo?.arcGlyphs,object.textLogo?.fontVersion);
    }
    let sourceTrace = getFoodMotifAssetTrace(object);
    if (!sourceTrace) {
      const source = rasterFor(await loadImage(object.logoData));
      sourceTrace = traceRaster(source.context.getImageData(0,0,source.canvas.width,source.canvas.height),object.traceOptions);
    }
    if (!sourceTrace.rings?.length || !sourceTrace.bounds?.width || !sourceTrace.bounds?.height) throw new Error('客户缩略图的图案没有有效轮廓。');
    const trace = curveTrace(sourceTrace,placement.arc,object.textLogo?.arcGlyphs);
    let colorImage = null;
    if (object.appearanceMode === 'color') {
      if (object.logoSource === 'text' || !imageData(object.logoColorData)) throw new Error('客户缩略图缺少冻结的彩标原色。');
      colorImage = await loadImage(object.logoColorData);
      const colorSize = sizeOf(colorImage);
      if (Math.max(colorSize.width,colorSize.height) > 2400) colorImage = rasterFor(colorImage).canvas;
    }
    entries.push({object,sourceTrace,trace,colorImage});
  }
  return {productImage,product,size,entries};
}

function renderPhoto({productImage,product,size,entries}) {
  const scale = Math.min(1,960/Math.max(size.width,size.height));
  const output = canvasFor(Math.max(1,Math.round(size.width*scale)),Math.max(1,Math.round(size.height*scale)));
  output.context.fillStyle = '#fff'; output.context.fillRect(0,0,output.canvas.width,output.canvas.height);
  output.context.save(); output.context.scale(scale,scale); output.context.drawImage(productImage,0,0);
  try { for (const entry of entries) drawArtwork(output.context,entry,product,size); }
  finally { output.context.restore(); }
  return output.canvas.toDataURL('image/jpeg',.94);
}

/** Render only a frozen, currently confirmed snapshot. Missing snapshots return
 * null; broken assets/configuration reject so callers never archive a guessed
 * preview. The caller must match project ID, revision and confirmation time to
 * its historical customer record before requesting a backfill.
 */
export async function renderCustomerRecordThumbnail(project,{loadImage}={}) {
  if (!project || !Number.isSafeInteger(project.revision) || project.revision < 1 || project.confirmed?.revision !== project.revision ||
      !Number.isFinite(Date.parse(project.confirmed?.at)) || !project.templateSnapshot ||
      project.templateSnapshot.id !== project.productId || !imageData(project.templateSnapshot.image)) return null;
  if (Array.isArray(project.objects) && !project.objects.some(object => object?.logoData)) return null;
  if (typeof loadImage !== 'function') throw new TypeError('客户缩略图缺少图片读取方法。');
  const snapshot = hydrateProject(project), artwork = await frozenArtwork(snapshot,snapshot.templateSnapshot,loadImage);
  return artwork ? renderPhoto(artwork) : null;
}

function validateColorGeometry({product,size,entries}) {
  for (const {object,trace} of entries) {
    const b=trace.bounds,g=geometry(product,size,object.placement);
    if (!b || !['minX','minY','maxX','maxY','width','height'].every(key=>finite(b[key])) || b.width<=0 || b.height<=0 ||
        !['cx','cy','width','height','angle'].every(key=>finite(g[key])) || g.width<=0 || g.height<=0 ||
        !Array.isArray(trace.rings) || !trace.rings.length || trace.rings.some(ring=>!Array.isArray(ring)||ring.length<4||
          ring.some(point=>!Array.isArray(point)||point.length!==2||!point.every(finite))||
          ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])) {
      throw new Error('彩色LOGO记录的图案几何无效。');
    }
  }
}

function validateConfirmationPlacement({product,size,entries}) {
  validateColorGeometry({product,size,entries});
  for (const {object,sourceTrace,trace} of entries) {
    let g=geometry(product,size,object.placement);
    if (object.logoSource==='text' && validateArc(object.placement.arc)?.mode==='glyphs' && !object.placement.surfacePreview?.enabled) {
      g=projectGlyphArcPreview(sourceTrace,trace,object.placement.arc,object.textLogo?.arcGlyphs,g).geometry;
    }
    g=surfaceBounds(g,object.placement.surfacePreview);
    const c=Math.cos(g.angle),s=Math.sin(g.angle);
    for (const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const px=g.cx+x*g.width/2*c-y*g.height/2*s,py=g.cy+x*g.width/2*s+y*g.height/2*c;
      if (px<0 || py<0 || px>size.width || py>size.height) throw new Error('有对象超出产品照片，移回画面后再确认。');
    }
  }
}

/** Prepare one confirmed product from its frozen assets. The whole-order
 * caller awaits every product before committing any confirmation or file. */
export async function renderCustomerConfirmationArtifacts(project,{loadImage}={}) {
  if (!project || !Number.isSafeInteger(project.revision) || project.revision<1 || project.confirmed?.revision!==project.revision ||
      !Number.isFinite(Date.parse(project.confirmed?.at))) throw new Error('产品确认快照无效。');
  if (typeof loadImage!=='function') throw new TypeError('客户确认缺少图片读取方法。');
  const snapshot=hydrateProject(project),product=snapshot.templateSnapshot;
  if (!product || product.id!==snapshot.productId || !imageData(product.image)) throw new Error('产品缺少已保存的底图快照，请重新选择该款产品。');
  if (product.temporary && product.calibrated!==true) throw new Error('临时产品尚未标定尺寸，不能记录客户确认。');
  if (!snapshot.logoExportName?.trim() && snapshot.objects.some(object=>object.logoData&&(object.logoSource||'image')==='image'&&isGeneratedLogoName(object.logoName)) && suggestedLogoName(snapshot)==='LOGO') {
    throw new Error('请填写LOGO名称后再确认和导出PLT。');
  }
  const artwork=await frozenArtwork(snapshot,product,loadImage);
  if (!artwork) throw new Error('该款产品尚未添加文字或图案。');
  if (artwork.entries.some(({object})=>Math.abs(object.placement.rotation)>360)) throw new Error('图案旋转角度超出范围。');
  validateConfirmationPlacement(artwork);
  const combined=composeArtwork(artwork.entries.map(({trace,object})=>({trace,placement:object.placement})));
  const result=toHPGL(combined,{widthMm:combined.bounds.width,heightMm:combined.bounds.height,rotation:0,smallDetail:'auto'});
  return {thumbnail:renderPhoto(artwork),plt:{filename:logoPltFilename(snapshot),text:result.text},cleanup:result.cleanup};
}

/** Render a colour-history snapshot without asserting customer confirmation.
 * A caller-supplied product is also frozen before any asynchronous asset load.
 * Production geometry stays in the original flat millimetre plane; surface
 * projection and original colours are used only by the shared photo renderer.
 */
export async function renderColorLogoRecordArtifacts(project,{loadImage,product}={}) {
  if (!project || !Number.isSafeInteger(project.revision) || project.revision<1 || typeof project.productId!=='string' || !project.productId) {
    throw new Error('彩色LOGO记录的项目快照无效。');
  }
  if (typeof loadImage!=='function') throw new TypeError('彩色LOGO记录缺少图片读取方法。');
  const snapshot=hydrateProject(project), frozenProduct=structuredClone(product||snapshot.templateSnapshot);
  if (!frozenProduct || frozenProduct.id!==snapshot.productId || !(imageData(frozenProduct.image)||catalogImage(frozenProduct.image))) {
    throw new Error('彩色LOGO记录的产品图片快照无效或产品不匹配。');
  }
  const artwork=await frozenArtwork(snapshot,frozenProduct,loadImage);
  if (!artwork) throw new Error('彩色LOGO记录缺少图案。');
  validateColorGeometry(artwork);
  const thumbnail=renderPhoto(artwork);
  let pltIssue='';
  if (frozenProduct.temporary&&!frozenProduct.calibrated) pltIssue='临时产品尚未标定尺寸，暂不能生成生产PLT。';
  else if (!(typeof snapshot.logoExportName==='string'&&snapshot.logoExportName.trim())&&snapshot.objects.some(object=>object.logoData&&(object.logoSource||'image')==='image'&&isGeneratedLogoName(object.logoName))&&suggestedLogoName(snapshot)==='LOGO') {
    pltIssue='请填写LOGO名称后再生成PLT。';
  }
  if (pltIssue) return {thumbnail,pltIssue};
  try {
    const combined=composeArtwork(artwork.entries.map(({trace,object})=>({trace,placement:object.placement})));
    const result=toHPGL(combined,{widthMm:combined.bounds.width,heightMm:combined.bounds.height,rotation:0,smallDetail:'auto'});
    return {thumbnail,plt:{filename:logoPltFilename(snapshot),text:result.text},pltIssue:''};
  } catch(error) {
    return {thumbnail,pltIssue:error?.message||'生产PLT生成失败，请检查冻结的图案轮廓。'};
  }
}
