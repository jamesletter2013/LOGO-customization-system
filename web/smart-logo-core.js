import {suggestLogoAutoSettings,suggestLogoBackgroundSettings,suggestLogoDetailSettings} from './cutout-core.js?v=4b37e42401e4';

// A single separation between ink and paper. Repeatedly splitting the light
// tail mistakes JPEG noise and pale decorative fills for meaningful ink.
export function suggestLogoSmartSettings(image,{crop={x:0,y:0,width:image.width,height:image.height},alphaThreshold=128}={}){
  const legacy=suggestLogoAutoSettings(image,{crop,alphaThreshold});
  const detail=suggestLogoDetailSettings(image,{crop,alphaThreshold});
  if(detail.mode==='cartoon')return {...detail,smartVersion:1,smartReason:'检测到黑色围边与彩色填色，保留轮廓和实心文字'};
  const bins=new Float64Array(256);let count=0,total=0,transparent=0;
  const x0=Math.max(0,Math.floor(crop.x)),y0=Math.max(0,Math.floor(crop.y)),x1=Math.min(image.width,Math.ceil(crop.x+crop.width)),y1=Math.min(image.height,Math.ceil(crop.y+crop.height));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=(y*image.width+x)*4;if(image.data[i+3]<alphaThreshold){transparent++;continue;}
    const l=Math.round(.2126*image.data[i]+.7152*image.data[i+1]+.0722*image.data[i+2]);bins[l]++;count++;total+=l;
  }
  if(transparent>(x1-x0)*(y1-y0)*.05)return {mode:'alpha',smartVersion:1,smartReason:'保留透明原稿的全部笔画'};
  if(!count)return {...legacy,smartVersion:1};
  let weight=0,sum=0,best=-1,first=127,last=127;
  for(let t=0;t<255;t++){
    weight+=bins[t];sum+=bins[t]*t;if(!weight||weight===count)continue;
    const d=sum/weight-(total-sum)/(count-weight),score=weight*(count-weight)*d*d;
    if(score>best+Math.max(1,best)*1e-12){best=score;first=last=t;}else if(Math.abs(score-best)<=Math.max(1,best)*1e-12)last=t;
  }
  const threshold=(first+last)/2+.5;
  const bg=suggestLogoBackgroundSettings(image,{crop,alphaThreshold}).color;
  const l=.2126*bg[0]+.7152*bg[1]+.0722*bg[2];
  const mode=l>=threshold?'dark':'light';
  return {mode:'auto',autoMode:mode,autoModeVersion:2,threshold,toneEdgeWidth:2,smartVersion:1,smartReason:mode==='dark'?'分离亮底与有效墨色，保留图案亮部留白':'保留浅色原字形，排除深色底'};
}

/** Locate a row of large existing glyph components, without recognizing or
 * redrawing text. Returned regions remain editable and are only a candidate. */
export function suggestLetteringRegions(mask,crop={x:0,y:0}){
  const {width:w,height:h,data}=mask,seen=new Uint8Array(w*h),queue=new Int32Array(w*h),parts=[];
  for(let s=0;s<w*h;s++){
    if(seen[s]||data[s*4+3]<128)continue;seen[s]=1;queue[0]=s;let read=0,n=1,minX=w,maxX=0,minY=h,maxY=0;
    while(read<n){const p=queue[read++],x=p%w,y=Math.floor(p/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      for(const q of [x>0?p-1:-1,x+1<w?p+1:-1,y>0?p-w:-1,y+1<h?p+w:-1])if(q>=0&&!seen[q]&&data[q*4+3]>=128){seen[q]=1;queue[n++]=q;}
    }
    const width=maxX-minX+1,height=maxY-minY+1;if(n>=12&&width>=3&&height>=4)parts.push({x:minX,y:minY,width,height,area:n,seed:[s%w,Math.floor(s/w)]});
  }
  const anchors=parts.filter(p=>p.height>=h*.2&&p.width>=h*.07&&p.width<=w*.42&&p.height/p.width<6&&p.area/(p.width*p.height)>.12);
  if(anchors.length<2)throw new Error('没有找到稳定的文字行，请先框选文字，再重试');
  let group=[];for(const a of anchors){const row=anchors.filter(b=>Math.abs((a.y+a.height/2)-(b.y+b.height/2))<Math.max(a.height,b.height)*.4&&b.height/a.height>.45&&b.height/a.height<2.2);if(row.reduce((n,p)=>n+p.area,0)>group.reduce((n,p)=>n+p.area,0))group=row;}
  if(group.length<2)throw new Error('文字与装饰无法自动分开，请缩小文字范围');
  const pad=Math.max(2,Math.round(h*.008));
  return group.sort((a,b)=>a.x-b.x).slice(0,32).map(p=>({seed:[crop.x+p.seed[0],crop.y+p.seed[1]],rect:{x:crop.x+Math.max(0,p.x-pad),y:crop.y+Math.max(0,p.y-pad),width:Math.min(w,p.x+p.width+pad)-Math.max(0,p.x-pad),height:Math.min(h,p.y+p.height+pad)-Math.max(0,p.y-pad)},mode:mask.mode==='light'?'light':'dark',threshold:mask.threshold??180,toneEdgeWidth:2}));
}
