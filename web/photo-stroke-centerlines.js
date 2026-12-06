/** Generic run-centre evidence. No glyph names/fixture coordinates.
 * Wide merged runs are omitted. Bridged regions are marked unobserved.
 */
const median=a=>{const b=a.slice().sort((a,b)=>a-b);return b.length?b[Math.floor(b.length/2)]:0;};
const fit=p=>{const mx=p.reduce((s,x)=>s+x[0],0)/p.length,my=p.reduce((s,x)=>s+x[1],0)/p.length;let xy=0,xx=0;for(const[x,y]of p){xy+=(x-mx)*(y-my);xx+=(x-mx)**2;}const slope=xx?xy/xx:0;return{slope,intercept:my-slope*mx};};
const angle=s=>Math.atan(s)*180/Math.PI;
function quality(points){const f=fit(points.map(p=>[p.u,p.v])),r=points.map(p=>Math.abs(p.v-(f.slope*p.u+f.intercept)));return{...f,angle:angle(f.slope),maxResidual:Math.max(...r),medianResidual:median(r),thickness:median(points.map(p=>p.thickness))};}
function alongRuns(width,height,mask,vertical,options){
 const along=vertical?height:width,across=vertical?width:height,minThickness=Math.max(2,across*(options.minThicknessFraction??.025)),maxThickness=across*(options.maxThicknessFraction??.38),segments=[];
 const value=(u,v)=>vertical?mask[u*width+v]:mask[v*width+u];
 for(let u=0;u<along;u++){
  const candidates=[];let v=0;
  while(v<across){if(!value(u,v)){v++;continue;}const start=v;while(v<across&&value(u,v))v++;const thickness=v-start;if(thickness>=minThickness&&thickness<=maxThickness)candidates.push({u,v:(start+v-1)/2,thickness});}
  const pairs=[];for(let ti=0;ti<segments.length;ti++){const t=segments[ti],last=t.at(-1);if(u-last.u!==1)continue;
   for(let ci=0;ci<candidates.length;ci++){const p=candidates[ci],ratio=p.thickness/last.thickness,delta=Math.abs(p.v-last.v);if(ratio>=.65&&ratio<=1.55&&delta<=2.5)pairs.push({ti,ci,cost:delta+.5*Math.abs(Math.log(ratio))});}}
  pairs.sort((a,b)=>a.cost-b.cost);const usedT=new Set(),usedC=new Set();for(const p of pairs)if(!usedT.has(p.ti)&&!usedC.has(p.ci)){segments[p.ti].push(candidates[p.ci]);usedT.add(p.ti);usedC.add(p.ci);}candidates.forEach((p,i)=>{if(!usedC.has(i))segments.push([p]);});
 }
 // Retain only stable observed branches before considering any junction bridge.
 const stable=segments.filter(s=>s.length>=Math.max(4,along*.04)).map((points,id)=>({ids:[id],points,q:quality(points)})).filter(s=>Math.abs(s.q.angle)<=40&&s.q.maxResidual<=Math.max(2,s.q.thickness*.16));
 if(stable.length>600)return [];
 let candidates=stable.slice();
 // Join only nonoverlapping branches with compatible local tangents/thickness.
 for(let round=0;round<3;round++){
  const added=[];for(const a of candidates)for(const b of stable){const end=a.points.at(-1).u,start=b.points[0].u,gap=start-end;if(gap<2||gap>along*(options.bridgeFraction??.5)||a.ids.some(id=>b.ids.includes(id)))continue;
   const ratio=a.q.thickness/b.q.thickness;if(ratio<.72||ratio>1.4)continue;const points=[...a.points,...b.points],q=quality(points),angleMax=options.bridgeAngleDifference??17;
   if(Math.abs(q.angle)>40||Math.abs(q.angle-a.q.angle)>angleMax||Math.abs(q.angle-b.q.angle)>angleMax||q.maxResidual>Math.max(2.2,q.thickness*.16))continue;
   if(added.length<3000)added.push({ids:[...a.ids,...b.ids],points,q});}
  if(!added.length||candidates.length+added.length>4000)break;candidates.push(...added);
 }
 const viable=candidates.filter(t=>t.points.at(-1).u-t.points[0].u+1>=along*(options.minSpanFraction??.3)&&t.points.length>=along*(options.minCoverageFraction??.14));
 viable.sort((a,b)=>(b.points.length/(1+b.q.maxResidual*.08))-(a.points.length/(1+a.q.maxResidual*.08)));
 const usedIds=new Set(),accepted=[];
 for(const t of viable){if(t.ids.some(i=>usedIds.has(i)))continue;t.ids.forEach(i=>usedIds.add(i));const q=t.q,pts=t.points,span=pts.at(-1).u-pts[0].u+1;
  const branchIds=new Set(t.ids),branches=stable.filter(s=>s.ids.some(i=>branchIds.has(i)));
  accepted.push({orientation:vertical?'vertical':'horizontal',angleFromAxisDeg:q.angle,observedSpan:span,observedCount:pts.length,coverage:pts.length/span,medianThickness:q.thickness,branchAngleRange:[Math.min(...branches.map(s=>s.q.angle)),Math.max(...branches.map(s=>s.q.angle))],observedBranchCount:branches.length,maxUnobservedGap:Math.max(0,...pts.slice(1).map((p,i)=>p.u-pts[i].u-1)),maxLineResidual:q.maxResidual,medianLineResidual:q.medianResidual,points:pts.map(p=>({x:vertical?p.v:p.u,y:vertical?p.u:p.v,thickness:p.thickness})),segments:branches.map(a=>({count:a.points.length,from:a.points[0].u,to:a.points.at(-1).u,angleFromAxisDeg:a.q.angle}))});}
 return accepted;
}
export function detectStrokeCenterlines({width,height,mask},options={}){if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||!mask||mask.length!==width*height)throw new Error('Invalid binary glyph');return{horizontal:alongRuns(width,height,mask,false,options),vertical:alongRuns(width,height,mask,true,options)};}
