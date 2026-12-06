import {validateArc} from './arc-core.js';

export const MIN_TEXT_FONT_SIZE_PT=1;
export const MAX_TEXT_FONT_SIZE_PT=1000;
const POINTS_PER_MM=72/25.4;
const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;

function checkedPlacement(placement){
  if(!placement||typeof placement!=='object'||Array.isArray(placement)||!positive(placement.widthMm)||!positive(placement.heightMm)){
    throw new RangeError('文字宽高必须是有效的正毫米数。');
  }
  const arc=validateArc(placement.arc);
  if(arc&&arc.mode!=='glyphs')throw new RangeError('文字字号仅支持直排或逐字弧形，不支持图片整体弯曲。');
  return arc;
}
function checkedBounds(trace,label){
  const bounds=trace?.bounds;
  if(!bounds||!positive(bounds.width)||!positive(bounds.height))throw new RangeError(`${label}缺少有效轮廓尺寸。`);
  return bounds;
}

/** Font em size in typographic points, derived from the current physical
 * placement. This is not the ink-box height: a font may use only part of its
 * em for visible ink. Photo projection and camera zoom never enter the value.
 * Existing sizes are reported accurately, including those outside UI limits.
 */
export function textFontSizePt({placement,sourceTrace,trace,rasterScale,fontSizePx=512}={}){
  const arc=checkedPlacement(placement),source=checkedBounds(sourceTrace,'原文字');
  if(!positive(rasterScale)||!positive(fontSizePx))throw new RangeError('文字生成比例或字体像素字号无效。');
  const verticalScale=arc?placement.heightMm/checkedBounds(trace,'弧形文字').height*arc.designRatio/source.height:
    placement.heightMm/source.height;
  const size=verticalScale*rasterScale*fontSizePx*POINTS_PER_MM;
  if(!positive(size))throw new RangeError('当前文字字号超出可计算范围。');
  return size;
}

/** Uniformly resize the existing placement, preserving any intentional
 * width/height stretch as well as all position, rotation and arc metadata.
 * The caller may then compensate its visible centre in photo coordinates.
 */
export function resizeTextFont({placement,currentFontSizePt,fontSizePt}={}){
  checkedPlacement(placement);
  if(!positive(currentFontSizePt))throw new RangeError('当前文字字号无效，请重新生成文字。');
  if(!positive(fontSizePt)||fontSizePt<MIN_TEXT_FONT_SIZE_PT||fontSizePt>MAX_TEXT_FONT_SIZE_PT){
    throw new RangeError(`文字字号应在${MIN_TEXT_FONT_SIZE_PT}到${MAX_TEXT_FONT_SIZE_PT} pt之间。`);
  }
  const factor=fontSizePt/currentFontSizePt,widthMm=placement.widthMm*factor,heightMm=placement.heightMm*factor;
  if(!positive(widthMm)||!positive(heightMm))throw new RangeError('文字缩放后的宽高超出可计算范围。');
  return {...placement,widthMm,heightMm};
}
