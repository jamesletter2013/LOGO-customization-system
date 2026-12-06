import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {compactFontCatalog,buildTextFontIndex} from '../scripts/build-text-font-index.mjs';
import {validateFontCatalog,validateCoverage} from '../web/font-catalog.js';

const shaA='a'.repeat(64),shaB='b'.repeat(64),coverage=[[32,126],[19968,20010]],
  face={id:'sample',url:'assets/fonts/sample.woff2',sha256:shaA,weight:400,style:'normal',coverage,family:'示例字体',label:'示例',license:{name:'source license'},faceIndex:0};

test('compaction preserves every face and metadata, deduplicates identical coverage and preserves existing external URLs',()=>{
  const source={version:'catalog-v1',custom:{source:'unchanged'},fonts:[face,{...face,id:'sample-bold',weight:700},{...face,id:'external',sha256:shaB,coverage:undefined,coverageUrl:'../external-coverage.json'}]},before=structuredClone(source),{catalog,coverages}=compactFontCatalog(source);
  assert.deepEqual(source,before);assert.equal(catalog.fonts.length,3);assert.equal(coverages.size,1);assert.deepEqual(JSON.parse(coverages.get(shaA)),coverage);assert.deepEqual(catalog.custom,source.custom);
  for(let i=0;i<2;i++){const{coverage:removed,...metadata}=source.fonts[i];assert.deepEqual(catalog.fonts[i],{...metadata,coverageUrl:'assets/fonts/coverage/'+shaA+'.json'});assert.equal(Object.hasOwn(catalog.fonts[i],'coverage'),false);}
  const{coverage:removed,...external}=source.fonts[2];assert.deepEqual(catalog.fonts[2],external);assert.equal(validateFontCatalog(catalog).fonts.length,3);
});

test('conflicting same-file coverage and malformed original coverage fail before generating an index',()=>{
  assert.throws(()=>compactFontCatalog({fonts:[face,{...face,id:'conflict',coverage:[[32,100]]}]}),/不一致/);
  assert.throws(()=>compactFontCatalog({fonts:[{...face,coverage:[[40,30]]}]}),/字形覆盖/);
  assert.throws(()=>compactFontCatalog({fonts:[{...face,sha256:'bad'}]}),/文件信息/);
  const{catalog}=compactFontCatalog({fonts:[{...face,coverageUrl:'unused-old-url.json'}]});assert.equal(catalog.fonts[0].coverageUrl,'assets/fonts/coverage/'+shaA+'.json','inline data is authoritative when both fields exist');
});

test('generated coverage URLs resolve from text-logo.js to exact validated files and repeated generation is byte-stable',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'text-font-index-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const fonts=path.join(directory,'assets/fonts');await mkdir(fonts,{recursive:true});const source={version:7,fonts:[face,{...face,id:'bold',weight:700},{...face,id:'external',sha256:shaB,coverage:undefined,coverageUrl:'assets/fonts/external.json'}]},original=JSON.stringify(source,null,2)+'\n';await writeFile(path.join(fonts,'manifest.json'),original);
  const first=await buildTextFontIndex({sourceDirectory:directory}),index=await readFile(path.join(fonts,'catalog-index.json'),'utf8'),catalog=JSON.parse(index);
  assert.equal(first.fonts,3);assert.equal(first.coverageFiles,1);assert.equal(await readFile(path.join(fonts,'manifest.json'),'utf8'),original);
  for(const font of catalog.fonts.slice(0,2)){const url=new URL(font.coverageUrl,pathToFileURL(path.join(directory,'text-logo.js')));assert.deepEqual(validateCoverage(JSON.parse(await readFile(url,'utf8'))),coverage);}
  assert.equal(catalog.fonts[2].coverageUrl,source.fonts[2].coverageUrl);const names=await readdir(path.join(fonts,'coverage'));assert.deepEqual(names,[shaA+'.json']);const bytes=await readFile(path.join(fonts,'coverage',names[0]),'utf8');
  assert.deepEqual(await buildTextFontIndex({sourceDirectory:directory}),first);assert.equal(await readFile(path.join(fonts,'catalog-index.json'),'utf8'),index);assert.equal(await readFile(path.join(fonts,'coverage',names[0]),'utf8'),bytes);
  source.fonts[0]={...face,label:'新显示名'};await writeFile(path.join(fonts,'manifest.json'),JSON.stringify(source));await buildTextFontIndex({sourceDirectory:directory});assert.equal(JSON.parse(await readFile(path.join(fonts,'catalog-index.json'),'utf8')).fonts[0].label,'新显示名');
});

test('the real catalog keeps every exact face and coverage while fitting below 250KB',async()=>{
  const source=JSON.parse(await readFile(new URL('../web/assets/fonts/manifest.json',import.meta.url),'utf8')),{catalog,coverages}=compactFontCatalog(source);
  assert.equal(catalog.fonts.length,source.fonts.length);assert.ok(Buffer.byteLength(JSON.stringify(catalog))<250000);
  for(let i=0;i<source.fonts.length;i++){const original=source.fonts[i],next=catalog.fonts[i];assert.equal(next.id,original.id);assert.equal(next.sha256,original.sha256);if(original.coverage)assert.deepEqual(JSON.parse(coverages.get(original.sha256)),original.coverage);}
});
