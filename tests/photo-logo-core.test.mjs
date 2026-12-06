import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {analyzePhotoLogo,extractPhotoLogo,extractPhotoLogoPixels,extractPhotoLogoMonochrome} from '../web/photo-logo-core.js';
import {traceRaster} from '../web/trace-core.js';

// Decode the fixed original RGBA PNG fixture without browser/Python packages.
function rgbaPNG(path){
  const file=readFileSync(path);assert.deepEqual(file.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
  let width,height;const chunks=[];
  for(let offset=8;offset<file.length;){const length=file.readUInt32BE(offset),type=file.toString('ascii',offset+4,offset+8),data=file.subarray(offset+8,offset+8+length);if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);assert.equal(data[8],8);assert.equal(data[9],6);assert.equal(data[12],0);}if(type==='IDAT')chunks.push(data);offset+=length+12;}
  const raw=inflateSync(Buffer.concat(chunks)),stride=width*4,data=new Uint8ClampedArray(width*height*4),paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c;};
  for(let y=0;y<height;y++){const filter=raw[y*(stride+1)],row=y*stride;for(let x=0;x<stride;x++){const a=x>=4?data[row+x-4]:0,b=y?data[row-stride+x]:0,c=y&&x>=4?data[row-stride+x-4]:0;assert.ok(filter<=4);data[row+x]=(raw[y*(stride+1)+x+1]+(filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):filter===4?paeth(a,b,c):0))&255;}}
  return {width,height,data};
}
const source=rgbaPNG(new URL('./fixtures/photo-logo-bowl-source.png',import.meta.url));
const count=(image,rect,predicate=(data,i)=>data[i+3]>=128)=>{let total=0;for(let y=rect.y;y<rect.y+rect.height;y++)for(let x=rect.x;x<rect.x+rect.width;x++)if(predicate(image.data,(y*image.width+x)*4))total++;return total;};
const alpha=(image,x,y)=>image.data[(y*image.width+x)*4+3];
function synthetic(){
  const width=400,height=240,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,light=.72+.22*x/width+.04*y/height;data.set([105*light,190*light,220*light,255],i);}
  const image={width,height,data},paint=(x,y,w,h,color)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)data.set([...color,255],(yy*width+xx)*4);};
  const before=data.slice();paint(0,22,400,3,[20,35,45]);paint(60,90,70,90,[15,20,22]);for(let y=112;y<152;y++)for(let x=82;x<107;x++)data.set(before.subarray((y*width+x)*4,(y*width+x)*4+4),(y*width+x)*4);
  paint(172,100,50,65,[185,118,28]);paint(250,112,65,80,[12,18,20]);paint(170,95,1,1,[15,20,22]);return image;
}

test('actual bowl photo proposes all tiger and lettering, excluding the bowl rim',()=>{
  const before=source.data.slice(),analysis=analyzePhotoLogo(source);assert.deepEqual(analysis.roi,{x:47,y:80,width:528,height:273});
  assert.deepEqual(analysis.suggested,{version:1,roi:analysis.roi,contrast:.24,backgroundRadius:24,colorSensitivity:1,microtextureRadius:0});assert.equal(analysis.stats.regionEstimated,true);assert.ok(analysis.stats.borderComponents>0);assert.deepEqual(source.data,before);
  const out=extractPhotoLogo(source,analysis.suggested);assert.equal(out.width,615);assert.equal(out.height,401);assert.deepEqual(out.foregroundBounds,{x:55,y:88,width:512,height:257});assert.ok(out.stats.foregroundPixels>38000&&out.stats.foregroundPixels<40000);
  for(const [rect,min] of [[{x:55,y:88,width:152,height:148},11000],[{x:219,y:123,width:113,height:128},10000],[{x:347,y:153,width:109,height:137},8700],[{x:466,y:202,width:101,height:143},7500]])assert.ok(count(out,rect)>min,'every printed component must remain');
});
test('real background patches missed by global 204.5 threshold become transparent, including a patch inside estimated ROI',()=>{
  const out=extractPhotoLogoPixels(source,analyzePhotoLogo(source).suggested),patches=[{x:360,y:80,width:210,height:60},{x:0,y:0,width:615,height:65},{x:0,y:250,width:210,height:150},{x:0,y:355,width:615,height:46},{x:575,y:65,width:40,height:290}];
  for(const patch of patches){const old=count(source,patch,(d,i)=>.2126*d[i]+.7152*d[i+1]+.0722*d[i+2]<=204.5);assert.ok(old>6000);assert.equal(count(out,patch),0);}
  assert.ok(out.stats.discardedBorderPixels>3000);assert.ok(out.warnings.some(s=>/候选/.test(s)));assert.ok(out.warnings.some(s=>/不恢复/.test(s)));
});
test('actual character counters, tiger white spaces and original red/yellow RGB are retained without filling or recolouring',()=>{
  const out=extractPhotoLogo(source,analyzePhotoLogo(source).suggested);
  for(const [x,y]of[[290,153],[290,169],[255,195],[285,219],[433,215],[432,258],[135,200],[150,120]])assert.equal(alpha(out,x,y),0);
  assert.ok(count({width:615,data:out.rawColorData},{x:55,y:88,width:152,height:148},(d,i)=>d[i+3]>=128&&Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])>25)>8000);
  for(let i=0;i<out.data.length;i+=4){assert.equal(out.data[i+3],out.rawColorData[i+3]);assert.equal(out.data[i],0);assert.equal(out.data[i+1],0);assert.equal(out.data[i+2],0);if(out.data[i+3])assert.deepEqual(out.rawColorData.slice(i,i+4),source.data.slice(i,i+4));}
  const traced=traceRaster(out,{threshold:200,speckle:0,maxSize:2400});assert.ok(traced.stats.holes>=20,'visible holes must reach the existing vector pipeline');
});
test('local colour differences reject a coloured gradient surface while retaining disconnected ink and tiny original islands',()=>{
  const image=synthetic(),analysis=analyzePhotoLogo(image),out=extractPhotoLogo(image,analysis.suggested);
  assert.ok(analysis.roi.x<=60&&analysis.roi.x+analysis.roi.width>=315&&analysis.roi.y<=90&&analysis.roi.y+analysis.roi.height>=192);
  for(const [x,y]of[[65,100],[180,110],[260,120],[170,95]])assert.equal(alpha(out,x,y),255);
  for(const [x,y]of[[90,125],[15,160],[350,150],[200,40],[100,23]])assert.equal(alpha(out,x,y),0);
  assert.deepEqual(Array.from(out.rawColorData.slice((110*400+180)*4,(110*400+180)*4+4)),[185,118,28,255]);
});
test('manual ROI clips in original coordinates, shares alpha and roundtrips its recipe deterministically',()=>{
  const image=synthetic(),out=extractPhotoLogo(image,{version:1,roi:{x:171.2,y:99.2,width:52,height:67},contrast:.24,backgroundRadius:14,colorSensitivity:1});
  assert.deepEqual(out.roi,{x:171,y:99,width:53,height:68});assert.equal(out.data.length,image.data.length);assert.equal(alpha(out,65,100),0);assert.equal(alpha(out,180,110),255);
  const restored=extractPhotoLogo({width:image.width,height:image.height,data:image.data.slice()},JSON.parse(JSON.stringify(out.recipe)));assert.deepEqual(restored.data,out.data);assert.deepEqual(restored.rawColorData,out.rawColorData);assert.deepEqual(restored.recipe,out.recipe);
  assert.equal(extractPhotoLogo,extractPhotoLogoPixels);
});
test('empty, faint-alpha, invalid and unsupported extraction inputs fail clearly without producing a fake logo',()=>{
  const flat={width:40,height:30,data:new Uint8ClampedArray(40*30*4).fill(180)};for(let i=3;i<flat.data.length;i+=4)flat.data[i]=255;
  assert.throws(()=>analyzePhotoLogo(flat),e=>e.code==='NO_PHOTO_LOGO');assert.throws(()=>extractPhotoLogo(flat,{roi:{x:0,y:0,width:40,height:30}}),e=>e.code==='EMPTY_PHOTO_LOGO');
  for(const options of [{contrast:NaN},{contrast:.01},{contrast:1},{backgroundRadius:3},{backgroundRadius:12.5},{colorSensitivity:-1},{version:2},{roi:{x:0,y:0,width:0,height:30}},{roi:{x:800,y:0,width:10,height:10}}])assert.throws(()=>extractPhotoLogo(source,options),e=>/^INVALID_PHOTO_/.test(e.code));
  for(const image of [null,{width:1,height:1,data:[]},{width:NaN,height:1,data:new Uint8Array(4)},{width:4000,height:4000,data:new Uint8Array(0)}])assert.throws(()=>analyzePhotoLogo(image),e=>e.code==='INVALID_PHOTO_IMAGE');
  const faded=synthetic();for(let i=3;i<faded.data.length;i+=4)faded.data[i]=8;assert.throws(()=>extractPhotoLogo(faded,{roi:{x:0,y:0,width:400,height:240}}),e=>e.code==='EMPTY_PHOTO_LOGO');
});
test('excessive isolated photo noise has a bounded friendly failure',()=>{
  const width=450,height=450,data=new Uint8ClampedArray(width*height*4).fill(255);
  for(let y=1;y<height;y+=3)for(let x=1;x<width;x+=3)data.set([0,0,0,255],(y*width+x)*4);
  assert.throws(()=>analyzePhotoLogo({width,height,data}),e=>e.code==='PHOTO_TOO_COMPLEX'&&/背景/.test(e.message));
});

const textureSource=rgbaPNG(new URL('./fixtures/photo-logo-texture-bowl-source.png',import.meta.url));
test('actual embossed bowl estimates microtexture, rejects neutral relief dots and retains visible clipped coloured characters',()=>{
  const before=textureSource.data.slice(),analysis=analyzePhotoLogo(textureSource),out=extractPhotoLogo(textureSource,analysis.suggested);
  assert.equal(analysis.suggested.microtextureRadius,2);assert.equal(analysis.suggested.textureHue,15);assert.deepEqual(analysis.roi,{x:0,y:731,width:606,height:1413});
  assert.ok(analysis.stats.components<40);assert.ok(analysis.stats.textureComponentsDetected>1000);assert.equal(out.stats.textureColorGuided,true);
  for(const patch of [{x:0,y:0,width:1206,height:700},{x:650,y:500,width:400,height:1400}])assert.equal(count(out,patch),0,'embossed bowl dots must stay transparent');
  for(const [rect,min]of[[{x:0,y:750,width:530,height:560},140000],[{x:130,y:1330,width:460,height:400},98000],[{x:0,y:1780,width:440,height:364},63000]])assert.ok(count(out,rect)>min,'all visible printed character regions remain');
  for(const y of [950,975,1000,1960,2000,2050])assert.equal(alpha(out,0,y),255,'coloured printing at the photograph edge is not discarded as bowl background');
  assert.ok(out.warnings.some(s=>/裁断/.test(s)));assert.ok(out.warnings.some(s=>/设为0/.test(s)));assert.deepEqual(textureSource.data,before);
});
test('microtexture closes only bounded pits while keeping the actual large character counters and original tiger holes',()=>{
  const small=extractPhotoLogo(textureSource,{microtextureRadius:1,textureHue:15}),out=extractPhotoLogo(textureSource,{microtextureRadius:2,textureHue:15});
  assert.equal(out.stats.filledMicrotextureHoles,75);assert.equal(out.stats.filledMicrotexturePixels,194);assert.ok(small.stats.filledMicrotexturePixels<out.stats.filledMicrotexturePixels);
  for(const [x,y]of[[245,1200],[250,875],[395,1580],[230,1530]]){assert.equal(alpha(small,x,y),0);assert.equal(alpha(out,x,y),0);}
  const tiger=extractPhotoLogo(source,analyzePhotoLogo(source).suggested);assert.equal(tiger.recipe.microtextureRadius,0);assert.equal(tiger.stats.filledMicrotextureHoles,0);assert.equal(tiger.stats.foregroundPixels,38846);
  for(const [x,y]of[[290,153],[290,169],[135,200],[150,120]])assert.equal(alpha(tiger,x,y),0);
});
test('texture cleanup settings serialize, can be disabled, and reject invalid radii or hue values',()=>{
  const options=analyzePhotoLogo(textureSource).suggested,a=extractPhotoLogo(textureSource,options),b=extractPhotoLogo(textureSource,JSON.parse(JSON.stringify(a.recipe)));
  assert.deepEqual(a.data,b.data);assert.deepEqual(a.recipe,b.recipe);
  const off=extractPhotoLogo(textureSource,{...options,microtextureRadius:0});assert.equal(off.stats.filledMicrotextureHoles,0);assert.equal(off.stats.textureColorGuided,false);assert.equal(off.recipe.textureHue,undefined);
  for(const options of [{microtextureRadius:-1},{microtextureRadius:9},{microtextureRadius:.5},{textureHue:NaN},{textureHue:361}])assert.throws(()=>analyzePhotoLogo(source,options),e=>e.code==='INVALID_PHOTO_OPTIONS');
});

test('real monochrome detail separates yellow fill from existing tiger features while preserving the three solid text components exactly',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),before=structuredClone(extraction),detail=extractPhotoLogoMonochrome(source,extraction,{strength:.5});
  assert.equal(detail.stats.detailComponents,1);assert.equal(detail.stats.solidComponents,3);assert.ok(detail.stats.removedFillPixels>4000&&detail.stats.removedFillPixels<5000);
  for(const [x,y]of[[100,110],[90,110]]){assert.equal(alpha(extraction,x,y),255,'visible yellow fill is present in the source selection');assert.equal(alpha(detail,x,y),0,'yellow fill must not become an opaque black patch');}
  for(const [x,y]of[[113,123],[65,144],[115,157],[70,124],[135,102]])assert.equal(alpha(detail,x,y),255,'existing eye, mouth and outline contrast must remain visible');
  for(const rect of[{x:219,y:123,width:113,height:128},{x:347,y:153,width:109,height:137},{x:466,y:202,width:101,height:143}]){
    assert.equal(count(detail,rect),count(extraction,rect));for(let y=rect.y;y<rect.y+rect.height;y++)for(let x=rect.x;x<rect.x+rect.width;x++)assert.equal(alpha(detail,x,y),alpha(extraction,x,y));
  }
  assert.deepEqual(extraction,before,'conversion cannot overwrite the original colour/solid candidate');assert.equal(detail.monoData,detail.data);
});
test('monochrome detail is a source-ink subset with one alpha for black and colour refinement, preserving original counters',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),detail=extractPhotoLogoMonochrome(source,extraction);
  for(let i=0;i<detail.data.length;i+=4){assert.equal(detail.data[i+3],detail.rawColorData[i+3]);if(detail.data[i+3]){assert.ok(extraction.data[i+3]>0,'no inferred or redrawn pixels');assert.deepEqual(detail.rawColorData.slice(i,i+4),extraction.rawColorData.slice(i,i+4));}}
  for(const [x,y]of[[290,153],[290,169],[255,195],[285,219],[433,215],[432,258],[135,200],[150,120]])assert.equal(alpha(detail,x,y),0);
  const traced=traceRaster(detail,{threshold:200,speckle:0,maxSize:2400});assert.ok(traced.stats.holes>=25);assert.ok(traced.stats.paths>30,'the details must survive conversion into actual production contours');
});
test('monochrome detail strength can return exact solid ink, changes the multicolour component, and replays deterministically',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),solid=extractPhotoLogoMonochrome(source,extraction,{strength:0}),low=extractPhotoLogoMonochrome(source,extraction,{strength:.25}),high=extractPhotoLogoMonochrome(source,extraction,{strength:.75});
  assert.deepEqual(solid.data,extraction.data);assert.deepEqual(solid.rawColorData,extraction.rawColorData);assert.equal(solid.stats.removedFillPixels,0);
  assert.ok(low.stats.foregroundPixels>high.stats.foregroundPixels);assert.deepEqual(extractPhotoLogoMonochrome(source,extraction,JSON.parse(JSON.stringify(high.settings))).data,high.data);
  for(const strength of [-.1,1.1,NaN,Infinity,'0.5'])assert.throws(()=>extractPhotoLogoMonochrome(source,extraction,{strength}),e=>e.code==='INVALID_PHOTO_OPTIONS');
  assert.throws(()=>extractPhotoLogoMonochrome(source,{...extraction,width:614,data:new Uint8ClampedArray(614*401*4)}),e=>e.code==='INVALID_PHOTO_IMAGE');
});
test('the single-colour printed lettering on the embossed bowl remains solid in detail mode',()=>{
  const extraction=extractPhotoLogo(textureSource,analyzePhotoLogo(textureSource).suggested),detail=extractPhotoLogoMonochrome(textureSource,extraction,{strength:.5});
  assert.equal(detail.stats.detailComponents,0);assert.equal(detail.stats.removedFillPixels,0);assert.deepEqual(detail.data,extraction.data);assert.deepEqual(detail.rawColorData,extraction.rawColorData);
});
test('moving the source and frozen extraction changes no component policy or visible feature decision',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),width=700,height=450,dx=30,dy=12,image={width,height,data:new Uint8ClampedArray(width*height*4)},moved={width,height,data:new Uint8ClampedArray(width*height*4),rawColorData:new Uint8ClampedArray(width*height*4),recipe:extraction.recipe};
  for(let y=0;y<source.height;y++){const start=((y+dy)*width+dx)*4;image.data.set(source.data.subarray(y*615*4,(y+1)*615*4),start);moved.data.set(extraction.data.subarray(y*615*4,(y+1)*615*4),start);moved.rawColorData.set(extraction.rawColorData.subarray(y*615*4,(y+1)*615*4),start);}
  const detail=extractPhotoLogoMonochrome(image,moved);assert.equal(detail.stats.detailComponents,1);assert.equal(detail.stats.solidComponents,3);
  assert.equal(alpha(detail,100+dx,110+dy),0);for(const [x,y]of[[113,123],[65,144],[115,157]])assert.equal(alpha(detail,x+dx,y+dy),255);
});

function transparentArea(image,x,y){
  assert.ok(alpha(image,x,y)<128);const first=y*image.width+x,seen=new Set([first]),queue=[first];let touchesEdge=false;
  for(let head=0;head<queue.length;head++){const p=queue[head],px=p%image.width,py=Math.floor(p/image.width);if(px===0||py===0||px===image.width-1||py===image.height-1)touchesEdge=true;for(const q of[px?p-1:-1,px+1<image.width?p+1:-1,py?p-image.width:-1,py+1<image.height?p+image.width:-1])if(q>=0&&!seen.has(q)&&image.data[q*4+3]<128){seen.add(q);queue.push(q);}}
  return {area:seen.size,touchesEdge};
}
test('missing black-text contrast retains the exact earlier detail alpha and explicit 24 percent does the same',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),old=extractPhotoLogoMonochrome(source,extraction),explicit=extractPhotoLogoMonochrome(source,extraction,{strength:.5,textContrast:.24});
  assert.equal(createHash('sha256').update(old.data).digest('hex'),'6f1615b3d8e41ca2da2c915ccfcea534b4a821ca5295184297ac6304b048a8b8');assert.deepEqual(old.data,explicit.data);assert.deepEqual(old.rawColorData,explicit.rawColorData);assert.equal(old.settings.textContrast,.24);assert.equal(old.stats.removedTextHaloPixels,0);
});
test('independent black-text contrast opens actual fine counters without changing tiger detail or adding any ink',()=>{
  const extraction=extractPhotoLogo(source,analyzePhotoLogo(source).suggested),baseline=extractPhotoLogoMonochrome(source,extraction,{textContrast:.24}),clean=extractPhotoLogoMonochrome(source,extraction,{textContrast:.32});
  assert.equal(clean.stats.textContrastComponents,3);assert.equal(clean.stats.removedTextHaloPixels,918);assert.equal(clean.stats.removedFillPixels,baseline.stats.removedFillPixels);
  for(const [x,y]of[[290,153],[290,169]]){const before=transparentArea(baseline,x,y),after=transparentArea(clean,x,y);assert.ok(after.area>before.area);assert.equal(after.touchesEdge,false,'the visible internal counter remains a counter');}
  for(let y=80;y<245;y++)for(let x=45;x<215;x++){const p=(y*615+x)*4;assert.deepEqual(clean.data.slice(p,p+4),baseline.data.slice(p,p+4));assert.deepEqual(clean.rawColorData.slice(p,p+4),baseline.rawColorData.slice(p,p+4));}
  for(let i=0;i<clean.data.length;i+=4){assert.equal(clean.data[i+3],clean.rawColorData[i+3]);if(clean.data[i+3]){assert.ok(baseline.data[i+3]>0);assert.deepEqual(clean.rawColorData.slice(i,i+4),baseline.rawColorData.slice(i,i+4));}}
  assert.deepEqual(extractPhotoLogoMonochrome(source,extraction,JSON.parse(JSON.stringify(clean.settings))).data,clean.data);
});
test('black-text contrast remains separate from coloured single-ink lettering, and validates the supported range',()=>{
  const extraction=extractPhotoLogo(textureSource,analyzePhotoLogo(textureSource).suggested),baseline=extractPhotoLogoMonochrome(textureSource,extraction),clean=extractPhotoLogoMonochrome(textureSource,extraction,{textContrast:.48});
  assert.equal(clean.stats.textContrastComponents,0);assert.equal(clean.stats.removedTextHaloPixels,0);assert.deepEqual(clean.data,baseline.data);assert.deepEqual(clean.rawColorData,baseline.rawColorData);
  const small=extractPhotoLogo(source,analyzePhotoLogo(source).suggested);for(const textContrast of[.23,.49,NaN,Infinity,'0.32'])assert.throws(()=>extractPhotoLogoMonochrome(source,small,{textContrast}),e=>e.code==='INVALID_PHOTO_OPTIONS');
});
