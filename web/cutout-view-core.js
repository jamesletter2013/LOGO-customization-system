/** View-only geometry: offsets are unrestricted CSS pixels from fit centre. */
export function cutoutViewRect({width,height,imageWidth,imageHeight,zoom=1,x=0,y=0,padding=0}){
  if(![width,height,imageWidth,imageHeight].every(n=>Number.isFinite(n)&&n>0)||![zoom,x,y,padding].every(Number.isFinite)||zoom<=0||padding<0)throw new RangeError('抠图查看尺寸无效');
  const scale=Math.min(Math.max(1,width-padding*2)/imageWidth,Math.max(1,height-padding*2)/imageHeight)*zoom;
  const w=imageWidth*scale,h=imageHeight*scale;
  return{left:(width-w)/2+x,top:(height-h)/2+y,width:w,height:h};
}

/** Retain the exact image point beneath the cursor, including outside edges. */
export function anchoredCutoutView(view,nextZoom,point){
  if(!point||![point.x,point.y,nextZoom].every(Number.isFinite)||nextZoom<=0)throw new RangeError('抠图查看位置无效');
  const before=cutoutViewRect(view),after=cutoutViewRect({...view,zoom:nextZoom});
  const u=(point.x-before.left)/before.width,v=(point.y-before.top)/before.height;
  return{zoom:nextZoom,x:(view.x||0)+point.x-after.left-u*after.width,y:(view.y||0)+point.y-after.top-v*after.height};
}
