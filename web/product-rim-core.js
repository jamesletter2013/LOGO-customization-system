const SIDE=128,SECTORS=16,HUES=24,SHELLS=3;
const valid=value=>value?.method==='elliptical-rim-hue-v1'&&Array.isArray(value.bins)&&value.bins.length===SECTORS*HUES*SHELLS&&
  value.bins.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&Array.isArray(value.coverage)&&value.coverage.length===SECTORS*SHELLS&&
  value.coverage.every(n=>Number.isFinite(n)&&n>=0&&n<=1);

export function decodeProductRim(value){
  if(!valid(value))return null;
  for(let cell=0;cell<value.coverage.length;cell++){
    const sum=value.bins.slice(cell*HUES,(cell+1)*HUES).reduce((a,b)=>a+b,0);
    if(sum>1.001||(value.coverage[cell]>0&&Math.abs(sum-1)>.001))return null;
  }
  return{method:value.method,bins:value.bins.slice(),coverage:value.coverage.slice()};
}

/** Preserve the colors of small printed rim lettering before 16px averaging
 * blends it with the rim. Only an extensive colored ellipse on a mostly
 * neutral background supplies this optional appearance evidence. */
export function describeProductRim(preview,crop){
  if(preview?.width!==SIDE||preview?.height!==SIDE||preview.data?.length!==SIDE*SIDE*4||!crop||
    !['x','y','width','height'].every(k=>Number.isFinite(crop[k]))||crop.width<20||crop.height<20)return null;
  const {data}=preview,cx=crop.x+crop.width/2,cy=crop.y+crop.height/2,rx=crop.width/2,ry=crop.height/2;
  const bins=new Array(SECTORS*HUES*SHELLS).fill(0),coverage=new Array(SECTORS*SHELLS).fill(0),totals=new Array(SECTORS*SHELLS).fill(0);
  let corners=0,coloredCorners=0;
  for(let y=Math.max(0,Math.floor(crop.y));y<Math.min(SIDE,Math.ceil(crop.y+crop.height));y++)for(let x=Math.max(0,Math.floor(crop.x));x<Math.min(SIDE,Math.ceil(crop.x+crop.width));x++){
    const nx=(x+.5-cx)/rx,ny=(y+.5-cy)/ry,r=Math.hypot(nx,ny),i=(y*SIDE+x)*4;
    const red=data[i],green=data[i+1],blue=data[i+2],hi=Math.max(red,green,blue),lo=Math.min(red,green,blue),chroma=hi-lo;
    const colored=data[i+3]>240&&chroma>=38&&hi>=65&&chroma/hi>=.2;
    if(r>=1.12){corners++;if(colored)coloredCorners++;}
    if(r<.65||r>1.03)continue;
    const sector=Math.floor((Math.atan2(ny,nx)+Math.PI)/(Math.PI*2)*SECTORS)%SECTORS;
    const shell=Math.min(SHELLS-1,Math.floor((r-.65)/.38*SHELLS)),cell=shell*SECTORS+sector;totals[cell]++;
    if(!colored)continue;
    coverage[cell]++;
    const hue=hi===red?((green-blue)/chroma+6)%6:hi===green?(blue-red)/chroma+2:(red-green)/chroma+4;
    const position=hue/6*HUES,lower=Math.floor(position),fraction=position-lower;
    bins[cell*HUES+lower%HUES]+=1-fraction;bins[cell*HUES+(lower+1)%HUES]+=fraction;
  }
  const sectorColors=new Array(SECTORS).fill(0),sectorTotal=new Array(SECTORS).fill(0);
  for(let cell=0;cell<coverage.length;cell++){
    sectorColors[cell%SECTORS]+=coverage[cell];sectorTotal[cell%SECTORS]+=totals[cell];
    const color=coverage[cell];coverage[cell]=totals[cell]?color/totals[cell]:0;
    for(let h=0;h<HUES;h++)bins[cell*HUES+h]=color?bins[cell*HUES+h]/color:0;
  }
  if(!corners||coloredCorners/corners>=.3||sectorColors.filter((n,i)=>sectorTotal[i]>0&&n/sectorTotal[i]>=.2).length<12)return null;
  return{method:'elliptical-rim-hue-v1',bins,coverage};
}

/** Compare hue mixtures and their position across the rim, allowing rotation.
 * Missing descriptors remain unknown; the caller decides how much this
 * optional evidence should influence a complete-product ranking. */
export function productRimDistance(a,b){
  if(!valid(a)||!valid(b))return null;
  const global=value=>{
    const out=new Array(HUES).fill(0);let total=0;
    for(let cell=0;cell<value.coverage.length;cell++)for(let h=0;h<HUES;h++){
      const n=value.bins[cell*HUES+h]*value.coverage[cell];out[h]+=n;total+=n;
    }
    return out.map(n=>total?n/total:0);
  };
  const ah=global(a),bh=global(b),palette=ah.reduce((sum,n,h)=>sum+Math.abs(n-bh[h]),0)/2;
  let best=1;
  for(let rotation=0;rotation<SECTORS;rotation++){
    let hue=0,area=0,weight=0;
    for(let shell=0;shell<SHELLS;shell++)for(let sector=0;sector<SECTORS;sector++){
      const x=shell*SECTORS+sector,y=shell*SECTORS+(sector+rotation)%SECTORS,w=Math.min(a.coverage[x],b.coverage[y]);
      for(let h=0;h<HUES;h++)hue+=Math.abs(a.bins[x*HUES+h]-b.bins[y*HUES+h])*w/2;
      area+=Math.abs(a.coverage[x]-b.coverage[y]);weight+=w;
    }
    best=Math.min(best,.65*palette+.25*(weight?hue/weight:1)+.1*area/(SECTORS*SHELLS));
  }
  return best;
}
