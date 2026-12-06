import {ellipseArcLength,ellipseAngleAtLength} from './arc-core.js?v=70311a22f322';
import {circleTextAtPoint} from './circle-text-core.js?v=8fa4123d77b8';

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
const fail=message=>{throw new RangeError(message);};
const graphemes=text=>typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(text),item=>item.segment):Array.from(text);

/** Ephemeral IME geometry in photo pixels. Advances are measured by the UI
 * using the currently displayed font; this helper neither renders nor saves
 * text and never asks the artwork renderer to trace an intermediate syllable.
 * Native circle text follows the complete ellipse, including beyond the
 * currently committed ink. Other paths retain the caret's local tangent.
 */
export function layoutTextPathComposition({path,startCaret,text,advances,height=startCaret?.height??12,underlineOffset=height*.1}={}){
  if(!startCaret||![startCaret.x,startCaret.y].every(finite)||!positive(height)||!finite(underlineOffset))fail('输入法预编辑位置或字号无效。');
  if(typeof text!=='string'||text.length>2048||/[\r\n]/.test(text))fail('输入法预编辑文字无效。');
  const chars=graphemes(text);
  if(!Array.isArray(advances)||advances.length!==chars.length||advances.some(value=>!finite(value)||value<0))fail('输入法字宽度量无效。');
  const total=advances.reduce((sum,value)=>sum+value,0);
  if(!finite(total))fail('输入法预编辑长度超出范围。');
  const angle=startCaret.angleRad??startCaret.rotationRad??0;
  if(!finite(angle))fail('输入法预编辑方向无效。');
  let at;
  if(path?.circle){
    const circle=circleTextAtPoint(path.circle,startCaret),ratio=circle.ry/circle.rx,
      length=ellipseArcLength(ratio,0,circle.anchorAngle+Math.PI/2),direction=path.arc?.angle>0?-1:1,
      co=Math.cos(circle.angleRad),si=Math.sin(circle.angleRad);
    at=distance=>{
      const theta=ellipseAngleAtLength(ratio,length+direction*distance/circle.rx),x=circle.rx*Math.sin(theta),y=-circle.ry*Math.cos(theta),
        rotationRad=circle.angleRad+Math.atan2(direction*ratio*Math.sin(theta),direction*Math.cos(theta));
      return{x:circle.cx+x*co-y*si,y:circle.cy+x*si+y*co,rotationRad};
    };
  }else{
    const co=Math.cos(angle),si=Math.sin(angle);
    at=distance=>({x:startCaret.x+distance*co,y:startCaret.y+distance*si,rotationRad:angle});
  }
  let distance=0;
  const glyphs=chars.map((text,index)=>{const frame=at(distance),advance=advances[index];distance+=advance;return{text,...frame,advance};});
  const end=at(total),steps=Math.min(4096,Math.max(1,Math.ceil(total/4))),underlinePoints=total===0?[]:Array.from({length:steps+1},(_,index)=>{
    const frame=at(total*index/steps);
    return{x:frame.x-Math.sin(frame.rotationRad)*underlineOffset,y:frame.y+Math.cos(frame.rotationRad)*underlineOffset};
  });
  const result={glyphs,underlinePoints,endCaret:{x:end.x,y:end.y,angleRad:end.rotationRad,height}};
  if(!result.glyphs.every(glyph=>[glyph.x,glyph.y,glyph.rotationRad].every(finite))||!result.underlinePoints.every(point=>[point.x,point.y].every(finite))||![result.endCaret.x,result.endCaret.y,result.endCaret.angleRad].every(finite))fail('输入法预编辑路径超出范围。');
  return result;
}
