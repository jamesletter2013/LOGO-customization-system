import {describeProductRim} from './product-rim-core.js?v=df38b03c3d0b';

/** Foreground proposals for catalogue photos on a plain/gradient backdrop.
 * Keep the original image when no interior subject can be isolated. All work
 * is bounded to the 128px preview; text and thin dimension guides are removed
 * before comparing object shape, color and pattern.
 */
const SIDE=128;
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];

function morphology(mask,dilate){
  const out=new Uint8Array(mask.length);
  for(let y=0;y<SIDE;y++)for(let x=0;x<SIDE;x++){
    let value=dilate?0:1;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(x+dx<0||x+dx>=SIDE||y+dy<0||y+dy>=SIDE)continue;
      const pixel=mask[(y+dy)*SIDE+x+dx];value=dilate?(value|pixel):(value&pixel);
    }
    out[y*SIDE+x]=value;
  }
  return out;
}

function components(mask){
  const seen=new Uint8Array(mask.length),queue=new Int32Array(mask.length),out=[];
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||seen[start])continue;
    let read=0,write=1,left=SIDE,top=SIDE,right=0,bottom=0;queue[0]=start;seen[start]=1;
    while(read<write){const pixel=queue[read++],x=pixel%SIDE,y=Math.floor(pixel/SIDE);
      left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const xx=x+dx,yy=y+dy;if(xx<0||xx>=SIDE||yy<0||yy>=SIDE)continue;
        const next=yy*SIDE+xx;if(mask[next]&&!seen[next]){seen[next]=1;queue[write++]=next;}
      }
    }
    if(write>=25&&!((left===0&&right===SIDE)||(top===0&&bottom===SIDE)))out.push({left,top,right,bottom,area:write});
  }
  return out.sort((a,b)=>b.area-a.area);
}

function proposals(mask){
  const regions=components(mask),out=[];
  for(const seed of regions.slice(0,4)){
    if(seed.right-seed.left<20||seed.bottom-seed.top<24)continue;
    let {left,top,right,bottom}=seed;
    for(const other of regions){
      const overlapX=Math.max(0,Math.min(right,other.right)-Math.max(left,other.left));
      const overlapY=Math.max(0,Math.min(bottom,other.bottom)-Math.max(top,other.top));
      const gapX=Math.max(0,Math.max(left,other.left)-Math.min(right,other.right));
      const gapY=Math.max(0,Math.max(top,other.top)-Math.min(bottom,other.bottom));
      if(other.area>40&&other.bottom-other.top>=8&&other.right-other.left>=6&&
          ((overlapX>=.45*Math.min(right-left,other.right-other.left)&&gapY<=9)||
           (overlapY>=.45*Math.min(bottom-top,other.bottom-other.top)&&gapX<=9))){
        left=Math.min(left,other.left);top=Math.min(top,other.top);right=Math.max(right,other.right);bottom=Math.max(bottom,other.bottom);
      }
    }
    if((right-left)*(bottom-top)>SIDE*SIDE*.8)continue;
    const columns=new Uint16Array(SIDE),rows=new Uint16Array(SIDE);
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)if(mask[y*SIDE+x]){columns[x]++;rows[y]++;}
    const maxColumn=Math.max(...columns),maxRow=Math.max(...rows);
    const xs=[],ys=[];for(let x=left;x<right;x++)if(columns[x]>=maxColumn*.45)xs.push(x);
    for(let y=top;y<bottom;y++)if(rows[y]>=maxRow*.25)ys.push(y);
    if(!xs.length||!ys.length)continue;
    left=xs[0];right=xs.at(-1)+1;top=ys[0];bottom=ys.at(-1)+1;
    const padY=Math.max(3,Math.floor(Math.max(0,(right-left)-(bottom-top))*.25));
    left=Math.max(0,left-3);right=Math.min(SIDE,right+3);top=Math.max(0,top-padY);bottom=Math.min(SIDE,bottom+padY);
    if(right-left<20||bottom-top<20)continue;
    const weight=seed.area*(1-Math.abs((left+right)/2-64)/128)*(1-Math.abs((top+bottom)/2-70)/180);
    out.push({x:left,y:top,width:right-left,height:bottom-top,weight});
  }
  return out;
}

// Thin colored rims can enclose a large pale product while contributing fewer
// pixels than a SKU caption. Recover a dominant enclosed interior before the
// caption and small alternate views can win by their combined dark area.
function enclosedColorSubject(mask,data,otherWeight=0){
  const boundary=morphology(mask,true),inside=Uint8Array.from(boundary,value=>1-value);
  const regions=components(inside).filter(region=>{
    const {left,top,right,bottom,area}=region,width=right-left,height=bottom-top;
    const fill=area/(width*height);
    if(left===0||top===0||right===SIDE||bottom===SIDE||width<20||height<14||
        area<384||area<SIDE*SIDE*.04||fill<.5||fill>.9)return false;
    let pale=0,total=0;
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)if(inside[y*SIDE+x]){
      const i=(y*SIDE+x)*4,hi=Math.max(data[i],data[i+1],data[i+2]),lo=Math.min(data[i],data[i+1],data[i+2]);
      total++;if(lo>135&&hi-lo<30)pale++;
    }
    return total>0&&pale/total>.85;
  });
  const main=regions[0];
  // Equal compartments/multiple products and a small mug-handle opening must
  // not replace the whole object with one arbitrary enclosed patch.
  if(!main||main.area<otherWeight*.6||(regions[1]&&main.area<regions[1].area*2))return null;
  // The interior excludes both the colored rim and the dilated boundary;
  // retain a margin for that rim and the shallow body below it.
  const pad=Math.max(3,Math.round(Math.max(main.right-main.left,main.bottom-main.top)*.1));
  const x=Math.max(0,main.left-pad),y=Math.max(0,main.top-pad);
  return{x,y,width:Math.min(SIDE,main.right+pad)-x,height:Math.min(SIDE,main.bottom+pad)-y};
}

function validate(preview){
  if(preview?.width!==SIDE||preview?.height!==SIDE||preview.data?.length!==SIDE*SIDE*4)throw new Error('商品主体预览尺寸无效');
}

/** Remove a narrow, uniform screenshot frame without treating a product's
 * white interior as background. The original poster remains a query as well. */
export function detectSkuFrame(preview){
  validate(preview);const {data}=preview;
  const background=[0,1,2].map(c=>median([data[c],data[(SIDE-1)*4+c],data[((SIDE-1)*SIDE)*4+c],data[(SIDE*SIDE-1)*4+c]]));
  if(Math.min(...background)<240)return null;
  const same=(x,y)=>[0,1,2].every(c=>Math.abs(data[(y*SIDE+x)*4+c]-background[c])<=12);
  const row=y=>{let count=0;for(let x=0;x<SIDE;x++)if(same(x,y))count++;return count/SIDE>.96;};
  const column=x=>{let count=0;for(let y=0;y<SIDE;y++)if(same(x,y))count++;return count/SIDE>.96;};
  let left=0,top=0,right=SIDE,bottom=SIDE;
  while(left<25&&column(left))left++;while(top<25&&row(top))top++;
  while(SIDE-right<25&&column(right-1))right--;while(SIDE-bottom<25&&row(bottom-1))bottom--;
  if(left<2||top<2||SIDE-right<2||SIDE-bottom<2||left>=25||top>=25||SIDE-right>=25||SIDE-bottom>=25)return null;
  return{x:Math.max(0,left-1),y:Math.max(0,top-1),width:right-left+2,height:bottom-top+2};
}

export function detectSkuSubject(preview){
  validate(preview);const {data}=preview,corners=[];
  for(const [left,top] of [[0,0],[123,0],[0,123],[123,123]]){
    const corner=[];for(let c=0;c<3;c++){const values=[];for(let y=top;y<top+5;y++)for(let x=left;x<left+5;x++)values.push(data[(y*SIDE+x)*4+c]);corner.push(median(values));}corners.push(corner);
  }
  const contrast=new Uint8Array(SIDE*SIDE),color=new Uint8Array(SIDE*SIDE);
  for(let y=0;y<SIDE;y++)for(let x=0;x<SIDE;x++){
    const xx=x/127,yy=y/127,residual=[];
    for(let c=0;c<3;c++){
      const background=(1-yy)*((1-xx)*corners[0][c]+xx*corners[1][c])+yy*((1-xx)*corners[2][c]+xx*corners[3][c]);
      residual.push(data[(y*SIDE+x)*4+c]-background);
    }
    const distance=Math.sqrt(residual.reduce((sum,v)=>sum+v*v,0)/3);
    const chroma=Math.max(Math.abs(residual[0]-residual[1]),Math.abs(residual[1]-residual[2]),Math.abs(residual[2]-residual[0]));
    contrast[y*SIDE+x]=Number(distance>30);color[y*SIDE+x]=Number(chroma>18);
  }
  const close=mask=>morphology(morphology(mask,true),false);
  const opened=morphology(morphology(close(contrast),false),true);
  const candidates=[...proposals(opened),...proposals(close(color))].sort((a,b)=>b.weight-a.weight);
  const enclosed=enclosedColorSubject(color,data,candidates[0]?.weight||0);
  if(enclosed)return enclosed;
  if(!candidates.length)return null;
  const {weight,...crop}=candidates[0];return crop;
}

// A pale enclosed component can be the well of a colored plate. Keep the
// learned whole-product box when color follows its elliptical rim and the
// corners outside that ellipse remain mostly neutral. A rectangular poster
// background also has color in those corners, so it does not get this guard.
function hasColoredRim(data,crop){
  const cx=crop.x+crop.width/2,cy=crop.y+crop.height/2,rx=crop.width/2,ry=crop.height/2;
  const sectors=Array.from({length:16},()=>({color:0,total:0}));let cornerColor=0,cornerTotal=0;
  for(let y=Math.max(0,Math.floor(crop.y));y<Math.min(SIDE,Math.ceil(crop.y+crop.height));y++)for(let x=Math.max(0,Math.floor(crop.x));x<Math.min(SIDE,Math.ceil(crop.x+crop.width));x++){
    const nx=(x+.5-cx)/rx,ny=(y+.5-cy)/ry,r=Math.hypot(nx,ny),i=(y*SIDE+x)*4;
    const colored=Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>=40&&data[i+3]>240;
    if(r>=1.12){cornerTotal++;if(colored)cornerColor++;}
    if(r<.68||r>1.03)continue;
    const sector=sectors[Math.floor((Math.atan2(ny,nx)+Math.PI)/(Math.PI*2)*16)%16];
    sector.total++;if(colored)sector.color++;
  }
  return cornerTotal>0&&cornerColor/cornerTotal<.15&&sectors.filter(s=>s.total>0&&s.color/s.total>=.3).length>=12;
}

/** A screenshot can make the entire SKU poster one learned foreground object.
 * Refine only an oversized proposal containing a substantial, enclosed pale
 * object. Edge-connected page panels and rectangular caption blocks cannot
 * replace the proposal; a tight product region is kept unchanged.
 */
export function refineSkuSubject(preview,crop){
  validate(preview);
  if(!crop||crop.width*crop.height<SIDE*SIDE*.4)return crop;
  const left=Math.max(0,Math.floor(crop.x)),top=Math.max(0,Math.floor(crop.y));
  const right=Math.min(SIDE,Math.ceil(crop.x+crop.width)),bottom=Math.min(SIDE,Math.ceil(crop.y+crop.height));
  const mask=new Uint8Array(SIDE*SIDE),{data}=preview;
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=(y*SIDE+x)*4,hi=Math.max(data[i],data[i+1],data[i+2]),lo=Math.min(data[i],data[i+1],data[i+2]);
    mask[y*SIDE+x]=Number(lo>135&&hi-lo<45&&data[i+3]>240);
  }
  const area=crop.width*crop.height;
  const candidates=components(mask).filter(r=>{
    const width=r.right-r.left,height=r.bottom-r.top,box=width*height,fill=r.area/box;
    return width>=20&&height>=14&&r.area>=Math.max(256,area*.06)&&box<area*.65&&fill>=.5&&fill<.9&&
      r.left>left+1&&r.top>top+1&&r.right<right-1&&r.bottom<bottom-1;
  });
  const main=candidates[0];if(!main)return crop;
  if(hasColoredRim(data,crop))return crop;
  // Preserve a narrow rim and the lower body around the pale interior.
  const pad=Math.max(2,Math.round(Math.max(main.right-main.left,main.bottom-main.top)*.05));
  const x=Math.max(left,main.left-pad),y=Math.max(top,main.top-pad);
  return{x,y,width:Math.min(right,main.right+pad)-x,height:Math.min(bottom,main.bottom+pad)-y};
}

/** Area-average the same foreground grid in the offline index and browser.
 * Keeping physical aspect separately avoids stretching shape comparisons.
 */
export function subjectDescriptor(preview,crop,naturalWidth=SIDE,naturalHeight=SIDE){
  validate(preview);if(!crop)return null;
  const {data}=preview,rgb=[];
  for(let row=0;row<16;row++)for(let col=0;col<16;col++){
    const x0=crop.x+col*crop.width/16,x1=crop.x+(col+1)*crop.width/16;
    const y0=crop.y+row*crop.height/16,y1=crop.y+(row+1)*crop.height/16;
    const sum=[0,0,0];let total=0;
    for(let y=Math.floor(y0);y<Math.ceil(y1);y++)for(let x=Math.floor(x0);x<Math.ceil(x1);x++){
      if(x<0||y<0||x>=SIDE||y>=SIDE)continue;
      const weight=Math.max(0,Math.min(x+1,x1)-Math.max(x,x0))*Math.max(0,Math.min(y+1,y1)-Math.max(y,y0));
      const pixel=(y*SIDE+x)*4,alpha=data[pixel+3]/255;
      for(let c=0;c<3;c++)sum[c]+=(data[pixel+c]*alpha+255*(1-alpha))*weight;
      total+=weight;
    }
    for(let c=0;c<3;c++)rgb.push(Math.round(total?sum[c]/total:255));
  }
  const rim=describeProductRim(preview,crop);
  return{width:crop.width/SIDE*naturalWidth,height:crop.height/SIDE*naturalHeight,rgb,...(rim?{rim}:{})};
}
