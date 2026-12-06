import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePltArchiveDownload} from '../web/customer-plt-download.js';

test('PLT bundle preserves individual filenames and production bytes in a UTF8 ZIP',async()=>{
  const files=[{filename:'面馆_碗_01.plt',text:'IN;SP1;PA;PU0,0;PD400,800;PU;SP0;\r\n'},{filename:'面馆_勺_02.plt',text:'IN;SP1;PA;PU0,0;PD1200,80;PU;SP0;\r\n'}];
  const result=preparePltArchiveDownload({filename:'面馆_全部产品PLT.zip',files}),bytes=new Uint8Array(await result.blob.arrayBuffer()),view=new DataView(bytes.buffer),decoder=new TextDecoder();let at=0;
  assert.equal(result.blob.type,'application/zip');assert.equal(result.name,'面馆_全部产品PLT.zip');
  for(const file of files){assert.equal(view.getUint32(at,true),0x04034b50);assert.equal(view.getUint16(at+6,true),0x0800);const size=view.getUint32(at+18,true),nameLength=view.getUint16(at+26,true);assert.equal(decoder.decode(bytes.slice(at+30,at+30+nameLength)),file.filename);assert.equal(decoder.decode(bytes.slice(at+30+nameLength,at+30+nameLength+size)),file.text);at+=30+nameLength+size;}
  assert.equal(view.getUint32(at,true),0x02014b50);assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);assert.equal(view.getUint16(bytes.length-14,true),2);
});

test('PLT bundle refuses path traversal, collisions, wrong payloads and invalid archive names',()=>{
  const file={filename:'one.plt',text:'IN;SP1;PU;'};
  for(const archive of [{filename:'../bad.zip',files:[file]},{filename:'ok.zip',files:[]},{filename:'ok.zip',files:[file,{...file,filename:'ONE.PLT'}]},{filename:'ok.zip',files:[{...file,filename:'../bad.plt'}]},{filename:'ok.zip',files:[{...file,text:'<script>'}]}])assert.throws(()=>preparePltArchiveDownload(archive));
});
