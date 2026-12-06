const copy=value=>structuredClone(value);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
export const penNode=point=>({point:point.slice(),in:point.slice(),out:point.slice()});
export function cubicPoint(a,b,t){const s=1-t;return [0,1].map(i=>s*s*s*a.point[i]+3*s*s*t*a.out[i]+3*s*t*t*b.in[i]+t*t*t*b.point[i]);}
function segmentProjection(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],n=dx*dx+dy*dy,t=n?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/n)):0;return {t,distance:distance(p,mix(a,b,t))};}
function flattenSegment(a,b,tolerance,emit){
  function visit(p0,p1,p2,p3,t0,t1,depth){
    if(Math.max(segmentProjection(p1,p0,p3).distance,segmentProjection(p2,p0,p3).distance)<=tolerance){emit(p3,t1);return;}
    if(depth>=20)throw new Error('曲线过于复杂，请分区域擦除');
    const q0=mix(p0,p1,.5),q1=mix(p1,p2,.5),q2=mix(p2,p3,.5),r0=mix(q0,q1,.5),r1=mix(q1,q2,.5),mid=mix(r0,r1,.5),tm=(t0+t1)/2;
    visit(p0,q0,r0,mid,t0,tm,depth+1);visit(mid,r1,q2,p3,tm,t1,depth+1);
  }
  visit(a.point,a.out,b.in,b.point,0,1,0);
}
/** Freeze cubic curves into a subpixel polygon accepted by the existing alpha pipeline. */
export function flattenPenPath(nodes,{closed=true,tolerance=.125,maxPoints=512}={}){
  if(!Array.isArray(nodes)||nodes.length<2)return [];
  if(!(tolerance>0)||!Number.isFinite(tolerance)||nodes.length>512||nodes.some(n=>['point','in','out'].some(k=>!Array.isArray(n[k])||n[k].length!==2||!n[k].every(Number.isFinite))))throw new Error('钢笔路径无效');
  const points=[nodes[0].point.slice()],count=nodes.length-(closed?0:1);
  for(let i=0;i<count;i++)flattenSegment(nodes[i],nodes[(i+1)%nodes.length],tolerance,(p)=>{if(distance(p,points.at(-1))>1e-9){points.push(p.slice());if(points.length>maxPoints+1)throw new Error('曲线细节过多，请分区域擦除');}});
  if(closed&&distance(points[0],points.at(-1))<1e-9)points.pop();
  if(points.length>maxPoints)throw new Error('曲线细节过多，请分区域擦除');return points;
}
export function hitPenPath(nodes,closed,point,toScreen,radius=7){
  for(let i=0;i<nodes.length;i++)if(distance(point,toScreen(nodes[i].point))<=radius)return {kind:'anchor',index:i};
  for(let i=0;i<nodes.length;i++)for(const side of ['in','out'])if(distance(nodes[i][side],nodes[i].point)>1e-7&&distance(point,toScreen(nodes[i][side]))<=radius)return {kind:'handle',index:i,side};
  let best=null;
  for(let i=0;i<nodes.length-(closed?0:1);i++){
    const a=nodes[i],b=nodes[(i+1)%nodes.length],samples=[{p:toScreen(a.point),t:0}];
    flattenSegment({point:toScreen(a.point),out:toScreen(a.out)},{point:toScreen(b.point),in:toScreen(b.in)},.4,(p,t)=>samples.push({p,t}));
    for(let j=1;j<samples.length;j++){const before=samples[j-1],after=samples[j],hit=segmentProjection(point,before.p,after.p);if(hit.distance<=radius&&(!best||hit.distance<best.distance))best={kind:'segment',index:i,t:before.t+(after.t-before.t)*hit.t,distance:hit.distance};}
  }
  return best;
}
export function bendPenSegment(nodes,index,t,delta){
  const result=copy(nodes),a=result[index],b=result[(index+1)%nodes.length],weight=3*t*(1-t);
  if(weight<.05)return result;
  for(const axis of [0,1]){a.out[axis]+=delta[axis]/weight;b.in[axis]+=delta[axis]/weight;}return result;
}

/** A view-only pen path. Only explicit deletion emits a production polygon. */
export function createPenSelection({canvases,getState,onUpdate,onErase,onError}){
  let nodes=[],closed=false,hover=null,drag=null,history=[],enabled=false;
  const overlays=new Map(),padding=24;
  const snapshot=()=>({nodes:copy(nodes),closed});
  const restore=s=>{nodes=copy(s.nodes);closed=s.closed;hover=null;};
  const notify=()=>onUpdate?.();
  const usable=()=>{const s=getState();return s.enabled&&!s.blocked&&s.width>0&&s.height>0;};
  function photoFrame(canvas){const s=getState();return canvas===canvases[0]?{x:0,y:0,width:s.width,height:s.height}:s.crop;}
  function pointer(e,canvas){const r=canvas.getBoundingClientRect(),f=photoFrame(canvas);return [f.x+(e.clientX-r.left)/r.width*f.width,f.y+(e.clientY-r.top)/r.height*f.height].map(v=>Math.round(v*1e9)/1e9);}
  function screen(canvas,p){const r=canvas.getBoundingClientRect(),f=photoFrame(canvas);return [r.left+(p[0]-f.x)/f.width*r.width,r.top+(p[1]-f.y)/f.height*r.height];}
  function release(g){try{g.canvas.releasePointerCapture?.(g.pointerId);}catch{}}
  function cancel(notifyChange=true){const g=drag;drag=null;if(g)release(g);nodes=[];closed=false;hover=null;history=[];if(notifyChange)notify();}
  function undo(){if(drag){finish(null,true);return;}if(history.length){restore(history.pop());notify();}}
  function finish(e,cancelled=false){
    const g=drag;if(!g||e&&e.pointerId!==g.pointerId)return;
    if(e&&!cancelled)move(e,g.canvas);drag=null;
    if(cancelled)restore(g.before);else{if(g.kind==='close')closed=true;if(JSON.stringify(g.before)!==JSON.stringify(snapshot())){history.push(g.before);if(history.length>100)history.shift();}}
    release(g);hover=null;notify();
  }
  function down(e,canvas){
    if(!usable()||drag||e.button!==0||e.isPrimary===false)return;
    const wrap=canvas.parentElement,r=wrap.getBoundingClientRect(),left=r.left+(wrap.clientLeft||0),top=r.top+(wrap.clientTop||0);
    if(e.clientX<left||e.clientY<top||e.clientX>=left+wrap.clientWidth||e.clientY>=top+wrap.clientHeight)return;
    e.preventDefault();e.stopImmediatePropagation?.();canvas.focus?.({preventScroll:true});
    const before=snapshot(),p=pointer(e,canvas),hit=hitPenPath(nodes,closed,[e.clientX,e.clientY],q=>screen(canvas,q));
    let kind=hit?.kind,index=hit?.index;
    if(kind==='anchor'&&index===0&&!closed&&nodes.length>=3)kind='close';
    if(!hit){if(closed)return;if(nodes.length>=512){onError?.(new Error('钢笔顶点过多，请分区域擦除'));return;}index=nodes.length;nodes.push(penNode(p));kind='create';}
    drag={canvas,pointerId:e.pointerId,kind,index,side:hit?.side,t:hit?.t,start:p,client:[e.clientX,e.clientY],before,base:copy(nodes),moved:false};hover=null;canvas.setPointerCapture?.(e.pointerId);notify();
  }
  function move(e,canvas){
    if(!usable())return;
    if(!drag){hover=!closed&&nodes.length?pointer(e,canvas):null;notify();return;}
    const g=drag;if(g.canvas!==canvas||g.pointerId!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation?.();
    if(!g.moved&&distance([e.clientX,e.clientY],g.client)<3)return;g.moved=true;
    const p=pointer(e,canvas),delta=[p[0]-g.start[0],p[1]-g.start[1]];nodes=copy(g.base);const n=nodes[g.index];
    if(g.kind==='create'||g.kind==='close'){n.out=[n.point[0]+delta[0],n.point[1]+delta[1]];n.in=[n.point[0]-delta[0],n.point[1]-delta[1]];}
    else if(g.kind==='anchor'){for(const key of ['point','in','out'])n[key]=[n[key][0]+delta[0],n[key][1]+delta[1]];}
    else if(g.kind==='handle'){n[g.side]=p;}
    else if(g.kind==='segment')nodes=bendPenSegment(g.base,g.index,g.t,delta);
    notify();
  }
  function straighten(e,canvas){
    if(!usable()||drag)return;const hit=hitPenPath(nodes,closed,[e.clientX,e.clientY],q=>screen(canvas,q));if(!hit)return;
    const before=snapshot();if(hit.kind==='segment'){nodes[hit.index].out=nodes[hit.index].point.slice();const next=nodes[(hit.index+1)%nodes.length];next.in=next.point.slice();}else if(hit.kind==='anchor'){nodes[hit.index].in=nodes[hit.index].point.slice();nodes[hit.index].out=nodes[hit.index].point.slice();}else return;
    e.preventDefault();e.stopImmediatePropagation?.();history.push(before);notify();
  }
  for(const canvas of canvases){
    const wrap=canvas.parentElement,overlay=document.createElement('canvas');overlay.className='cutout-pen-overlay';overlay.setAttribute('aria-hidden','true');
    Object.assign(overlay.style,{position:'absolute',display:'none',pointerEvents:'none',margin:'0',padding:'0',border:'0',borderRadius:'0',maxWidth:'none',maxHeight:'none',zIndex:'2'});
    wrap.style.position='relative';wrap.append(overlay);overlays.set(canvas,overlay);
    wrap.addEventListener('pointerdown',e=>down(e,canvas),true);
    wrap.addEventListener('pointermove',e=>move(e,canvas),true);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])wrap.addEventListener(type,e=>{if(drag?.canvas!==canvas||drag.pointerId!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation?.();finish(e,type!=='pointerup');},true);
    wrap.addEventListener('pointerleave',()=>{if(!drag&&hover){hover=null;notify();}});
    wrap.addEventListener('dblclick',e=>straighten(e,canvas),true);
    wrap.addEventListener('scroll',()=>draw());
  }
  function sync(){
    const next=!!getState().enabled;if(next!==enabled){enabled=next;if(!next)cancel(false);for(const canvas of canvases){const wrap=canvas.parentElement;wrap.style.padding=next?padding+'px':'';wrap.style.boxSizing=next?'border-box':'';}}
  }
  function draw(){
    sync();for(const canvas of canvases){const overlay=overlays.get(canvas),wrap=canvas.parentElement;overlay.style.display=enabled?'block':'none';if(!enabled)continue;
      const w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h)continue;const dpr=Math.min(2,globalThis.devicePixelRatio||1);overlay.width=Math.round(w*dpr);overlay.height=Math.round(h*dpr);Object.assign(overlay.style,{left:wrap.scrollLeft+'px',top:wrap.scrollTop+'px',width:w+'px',height:h+'px'});
      if(!nodes.length)continue;const ctx=overlay.getContext('2d'),r=wrap.getBoundingClientRect(),map=p=>{const q=screen(canvas,p);return[(q[0]-r.left-(wrap.clientLeft||0))*dpr,(q[1]-r.top-(wrap.clientTop||0))*dpr];};
      ctx.lineWidth=1.5*dpr;ctx.strokeStyle='#d73d4e';ctx.fillStyle='#d73d4e20';ctx.beginPath();ctx.moveTo(...map(nodes[0].point));
      for(let i=0;i<nodes.length-(closed?0:1);i++){const a=nodes[i],b=nodes[(i+1)%nodes.length];ctx.bezierCurveTo(...map(a.out),...map(b.in),...map(b.point));}
      if(closed){ctx.closePath();ctx.fill('evenodd');}else if(hover){const a=nodes.at(-1);ctx.bezierCurveTo(...map(a.out),...map(hover),...map(hover));}ctx.stroke();
      for(let i=0;i<nodes.length;i++){const n=nodes[i],a=map(n.point);for(const side of ['in','out'])if(distance(n[side],n.point)>1e-7){const h=map(n[side]);ctx.strokeStyle='#3a73b5';ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...h);ctx.stroke();ctx.fillStyle='#fff';ctx.fillRect(h[0]-3*dpr,h[1]-3*dpr,6*dpr,6*dpr);ctx.strokeRect(h[0]-3*dpr,h[1]-3*dpr,6*dpr,6*dpr);}const size=(i===0?9:6)*dpr;ctx.strokeStyle='#d73d4e';ctx.fillStyle='#fff';ctx.fillRect(a[0]-size/2,a[1]-size/2,size,size);ctx.strokeRect(a[0]-size/2,a[1]-size/2,size,size);}
    }
  }
  function erase(){if(!usable()||drag||!closed||nodes.length<3)return;try{const points=flattenPenPath(nodes);onErase(points);cancel();}catch(error){onError?.(error);}}
  function keydown(e){
    if(!usable()||!nodes.length||e.isComposing||['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable)return false;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation?.();cancel();return true;}
    if(['Delete','Backspace'].includes(e.key)&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();e.stopImmediatePropagation?.();e.stopPropagation?.();erase();return true;}return false;
  }
  return {sync,draw,cancel,undo,erase,keydown,get pending(){return nodes.length>0;},get count(){return nodes.length;},get closed(){return closed;},get dragging(){return !!drag;},get padding(){return enabled?padding:0;}};
}
