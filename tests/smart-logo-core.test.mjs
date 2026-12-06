import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestLogoSmartSettings,suggestLetteringRegions} from '../web/smart-logo-core.js';
import {extractLogoPixels} from '../web/cutout-core.js';

function image(w,h,draw){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set(draw(x,y),(y*w+x)*4);return {width:w,height:h,data};}
const a=(m,x,y)=>m.data[(y*m.width+x)*4+3];
test('single ink separation excludes near-white JPEG noise and keeps both saturated and dark ink',()=>{
 const im=image(100,60,(x,y)=>x>12&&x<40&&y>10&&y<50?[219,33,25,255]:x>60&&x<85&&y>10&&y<50?[28,25,22,255]:[248+x%8,248+x%8,248+x%8,255]);
 const before=im.data.slice(),s=suggestLogoSmartSettings(im),out=extractLogoPixels(im,{...s,mode:s.autoMode||s.mode});
 assert.equal(s.autoMode,'dark');assert.ok(s.threshold<220);assert.equal(a(out,20,25),255);assert.equal(a(out,70,25),255);assert.equal(a(out,2,25),0);assert.deepEqual(im.data,before);
});
test('bright internal detail remains a real transparent hole instead of a solid silhouette',()=>{
 const im=image(90,60,(x,y)=>x>15&&x<75&&y>10&&y<50?(x>30&&x<60&&y>20&&y<40?[234,223,205,255]:[210,35,16,255]):[255,255,255,255]);
 const s=suggestLogoSmartSettings(im),out=extractLogoPixels(im,{...s,mode:s.autoMode||s.mode});assert.equal(a(out,20,20),255);assert.equal(a(out,40,30),0);
});
test('white lettering on a red edge background chooses the light polarity',()=>{
 const im=image(100,50,(x,y)=>x>20&&x<80&&y>10&&y<40?[255,255,255,255]:[184,12,17,255]);const s=suggestLogoSmartSettings(im);assert.equal(s.autoMode,'light');const out=extractLogoPixels(im,{...s,mode:s.autoMode});assert.equal(a(out,30,20),255);assert.equal(a(out,0,0),0);
});
test('transparent original retains white ink instead of treating white as paper',()=>{
 const im=image(20,20,(x,y)=>x>3&&x<16&&y>3&&y<16?[255,255,255,255]:[0,0,0,0]);assert.equal(suggestLogoSmartSettings(im).mode,'alpha');
});
test('component row candidate keeps original brush components and excludes small distant splatter and pot rim',()=>{
 const m=image(260,100,(x,y)=>((x>=25&&x<55||x>=85&&x<115||x>=145&&x<180)&&y>10&&y<73)||x<7&&y<7||y>90?[0,0,0,255]:[0,0,0,0]);m.mode='light';m.threshold=190;const r=suggestLetteringRegions(m);assert.equal(r.length,3);assert.ok(r.every(p=>p.mode==='light'&&p.rect.y<20&&p.rect.y+p.rect.height<85));
});

test('component selection excludes a decoration inside its glyph bounding box, retains feathering and respects final manual repair',()=>{
 const im=image(60,40,(x,y)=>x>=15&&x<45&&y>=5&&y<35&&!(x>24&&x<35&&y>15&&y<25)?[255,255,255,255]:x===30&&y===20?[255,255,255,255]:[130,0,0,255]);
 const options={mode:'light',threshold:180,keepComponentSeeds:[[15,5]],edgeRefinement:'fine'},out=extractLogoPixels(im,options);assert.equal(a(out,15,10),255);assert.equal(a(out,30,20),0);
 const repaired=extractLogoPixels(im,{...options,manualStrokes:[{mode:'add',radius:.5,points:[[30.5,20.5]]}]});assert.equal(a(repaired,30,20),255);
 assert.deepEqual(extractLogoPixels(im,JSON.parse(JSON.stringify(options))).data,out.data);
 for(const value of [null,'bad',[[NaN,1]],Array.from({length:65},()=>[1,1])])assert.throws(()=>extractLogoPixels(im,{...options,keepComponentSeeds:value}));
});
