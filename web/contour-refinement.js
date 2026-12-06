// Bounded curve fitting in processing pixels. Source rings, counters and
// narrow strokes remain independent. No dilation, hole filling or new ink.
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
function segmentDistance(p,a,b){
  const x=b[0]-a[0],y=b[1]-a[1],d=x*x+y*y,t=d?clamp(((p[0]-a[0])*x+(p[1]-a[1])*y)/d,0,1):0;
  return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*y);
}
function area(points){let a=0;for(let i=1;i<points.length;i++)a+=points[i-1][0]*points[i][1]-points[i][0]*points[i-1][1];return a/2;}
function cubic(p,t){const u=1-t;return[0,1].map(k=>u*u*u*p[0][k]+3*u*u*t*p[1][k]+3*u*t*t*p[2][k]+t*t*t*p[3][k]);}
function split(p){const mix=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2],a=mix(p[0],p[1]),b=mix(p[1],p[2]),c=mix(p[2],p[3]),d=mix(a,b),e=mix(b,c),f=mix(d,e);return[[p[0],a,d,f],[f,e,c,p[3]]];}
function flatten(p,out,depth=0){
  if(depth>=10||Math.max(segmentDistance(p[1],p[0],p[3]),segmentDistance(p[2],p[0],p[3]))<=.025){out.push(p[3].slice());return;}
  const[a,b]=split(p);flatten(a,out,depth+1);flatten(b,out,depth+1);
}

/** Smooth sampled boundaries with short cubic segments, accepting only curves
 * within amount pixels of the original polygon in both directions. Sharp
 * macro-corners and <1.6px-wide local features are pinned. Accepted curves are
 * sampled to .025px flatness for path-only SVG/PLT. Zero is exactly unchanged.
 */
export function refineContour(ring,amount=.45){
  if(!amount||!Number.isFinite(amount)||ring.length<8)return ring;
  const n=ring.length-1,limit=Math.min(.65,Math.max(0,amount));
  if(!limit)return ring;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const[x,y]of ring){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  if(Math.min(maxX-minX,maxY-minY)<=3)return ring;
  const at=i=>ring[(i%n+n)%n],lengths=new Float64Array(n+1);
  for(let i=0;i<n;i++)lengths[i+1]=lengths[i]+distance(at(i),at(i+1));
  const total=lengths[n];if(!total)return ring;
  const along=(i,j)=>{const d=Math.abs(lengths[i]-lengths[j]);return Math.min(d,total-d);};
  const neighbour=(i,sign,span)=>{let j=i;for(let steps=0;steps<n-1;steps++){j=(j+sign+n)%n;if(along(i,j)>=span)return j;}return j;};
  const fixed=new Uint8Array(n),cells=new Map(),cell=p=>[Math.floor(p[0]/2),Math.floor(p[1]/2)];
  for(let i=0;i<n;i++){const[x,y]=cell(at(i)),key=x+','+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);}
  for(let i=0;i<n;i++){
    const p=at(i),a=at(neighbour(i,-1,3)),b=at(neighbour(i,1,3));
    const ax=a[0]-p[0],ay=a[1]-p[1],bx=b[0]-p[0],by=b[1]-p[1],den=Math.hypot(ax,ay)*Math.hypot(bx,by);
    if(den&&(ax*bx+ay*by)/den>-.45)fixed[i]=1;
    const[cx,cy]=cell(p);
    for(let dy=-1;dy<=1&&!fixed[i];dy++)for(let dx=-1;dx<=1&&!fixed[i];dx++)for(const j of cells.get((cx+dx)+','+(cy+dy))||[]){
      if(along(i,j)>4&&distance(p,at(j))<1.6){fixed[i]=1;break;}
    }
  }
  const smooth=Array.from({length:n},(_,i)=>{
    const p=at(i);if(fixed[i])return p.slice();let x=p[0],y=p[1],weight=1;
    for(const sign of [-1,1])for(let k=1;k<=Math.min(n-1,20);k++){
      const j=(i+sign*k+n)%n,d=along(i,j);if(d>2.8)break;
      const w=Math.exp(-d*d/(2*.8*.8));x+=at(j)[0]*w;y+=at(j)[1]*w;weight+=w;
    }
    x/=weight;y/=weight;const delta=Math.hypot(x-p[0],y-p[1]);
    return delta>limit?[p[0]+(x-p[0])*limit/delta,p[1]+(y-p[1])*limit/delta]:[x,y];
  });
  const point=i=>smooth[(i%n+n)%n];
  const tangent=(i,start,end)=>{
    let a,b;
    if(fixed[(i%n+n)%n]){if(i===start){a=point(i);b=point(Math.min(end,i+2));}else{a=point(Math.max(start,i-2));b=point(i);}}
    else{a=point(neighbour(i%n,-1,2));b=point(neighbour(i%n,1,2));}
    const d=distance(a,b);return d?[(b[0]-a[0])/d,(b[1]-a[1])/d]:[1,0];
  };
  const out=[point(0).slice()];
  function fit(start,end,depth=0){
    const a=point(start),b=point(end),ta=tangent(start,start,end),tb=tangent(end,start,end),chord=distance(a,b),h=Math.min(lengths[end]-lengths[start],chord*1.5)/3;
    const curve=[a,[a[0]+ta[0]*h,a[1]+ta[1]*h],[b[0]-tb[0]*h,b[1]-tb[1]*h],b];
    const samples=[a];for(let k=1;k<=16;k++)samples.push(cubic(curve,k/16));
    let error=0;
    for(const p of samples){let nearest=Infinity;for(let j=start;j<end;j++)nearest=Math.min(nearest,segmentDistance(p,at(j),at(j+1)));error=Math.max(error,nearest);}
    for(let j=start;j<=end;j++){let nearest=Infinity;for(let k=1;k<samples.length;k++)nearest=Math.min(nearest,segmentDistance(at(j),samples[k-1],samples[k]));error=Math.max(error,nearest);}
    if(error<=limit-.005){flatten(curve,out);return;}
    if(depth<10&&end-start>1){const target=(lengths[start]+lengths[end])/2;let mid=start+1;while(mid<end-1&&lengths[mid]<target)mid++;fit(start,mid,depth+1);fit(mid,end,depth+1);}
    else out.push(b.slice());
  }
  let start=0;
  for(let i=1;i<=n;i++)if(i===n||fixed[i]||lengths[i]-lengths[start]>=3){fit(start,i);start=i;}
  out[out.length-1]=out[0].slice();
  if(out.length<4||out.length>250000||area(out)*area(ring)<=0)return ring;
  return out;
}
