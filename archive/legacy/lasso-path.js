// Simplify a complete closed selection; never truncate its tail to fit a limit.
function segmentDistanceSquared(p,a,b){const x=b[0]-a[0],y=b[1]-a[1],d=x*x+y*y,t=d?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/d)):0;return (p[0]-a[0]-t*x)**2+(p[1]-a[1]-t*y)**2;}
function simplifyOpen(points,tolerance){
 if(points.length<3)return points.slice();const keep=new Uint8Array(points.length),stack=[[0,points.length-1]];keep[0]=keep[points.length-1]=1;
 while(stack.length){const[a,b]=stack.pop();let max=tolerance*tolerance,index=-1;for(let i=a+1;i<b;i++){const d=segmentDistanceSquared(points[i],points[a],points[b]);if(d>max){max=d;index=i;}}if(index>=0){keep[index]=1;stack.push([a,index],[index,b]);}}
 return points.filter((_,i)=>keep[i]);
}
export function simplifyLassoPath(input,{tolerance=.25,maxTolerance=tolerance*2,maxPoints=512}={}){
 if(!Array.isArray(input)||input.length>8192||!Number.isFinite(tolerance)||tolerance<0||!Number.isFinite(maxTolerance)||maxTolerance<tolerance||!Number.isSafeInteger(maxPoints)||maxPoints<3||maxPoints>512||input.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw new Error('套索选区无效或过于复杂，请分次圈选');
 const points=[];for(const p of input)if(!points.length||Math.hypot(p[0]-points.at(-1)[0],p[1]-points.at(-1)[1])>1e-7)points.push(p.slice());
 if(points.length>1&&Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])<1e-7)points.pop();
 if(points.length<3)return [];
 let split=1,farthest=0;for(let i=1;i<points.length;i++){const d=(points[i][0]-points[0][0])**2+(points[i][1]-points[0][1])**2;if(d>farthest){split=i;farthest=d;}}
 if(!points.some(p=>segmentDistanceSquared(p,points[0],points[split])>1e-12))return [];
 let result=[];
 for(let attempt=0;attempt<5;attempt++){
  const t=attempt===4?maxTolerance:Math.min(maxTolerance,tolerance*2**attempt),a=simplifyOpen(points.slice(0,split+1),t),b=simplifyOpen([...points.slice(split),points[0]],t);result=a.slice(0,-1).concat(b.slice(0,-1));
  if(result.length<=maxPoints)break;
 }
 if(result.length>maxPoints)throw new Error('套索细节过多，请分两次圈选，避免选区失真');
 return result.length>=3?result:[];
}
