import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareLogoImageDownload} from '../web/logo-image-download.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1sAAAAASUVORK5CYII=','base64');
const image=(name='万豪中餐厅.png',bytes=png,type='image/png')=>({name,blob:new Blob([bytes],{type})});

function zipEntries(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=at=>view.getUint16(at,true),u32=at=>view.getUint32(at,true),end=bytes.length-22;
  assert.equal(u32(end),0x06054b50);assert.equal(u16(end+4),0);assert.equal(u16(end+6),0);assert.equal(u16(end+8),u16(end+10));assert.equal(u16(end+20),0);
  const start=u32(end+16),size=u32(end+12),out=[];let at=start,localEnd=0;
  assert.equal(start+size,end);
  for(let i=0;i<u16(end+10);i++){
    assert.equal(u32(at),0x02014b50);assert.equal(u16(at+4),0x0314);assert.equal(u16(at+6),20);assert.equal(u16(at+8),0x0800);assert.equal(u16(at+10),0);assert.equal(u32(at+38),0x81a40000);
    assert.equal(u32(at+20),u32(at+24));assert.equal(u16(at+30),0);assert.equal(u16(at+32),0);assert.equal(u16(at+34),0);
    const offset=u32(at+42),length=u16(at+28),nameBytes=bytes.slice(at+46,at+46+length),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes),dataLength=u32(at+24);
    assert.equal(offset,localEnd);assert.equal(u32(offset),0x04034b50);assert.equal(u16(offset+4),20);assert.equal(u16(offset+6),0x0800);assert.equal(u16(offset+8),0);
    assert.equal(u32(offset+14),u32(at+16));assert.equal(u32(offset+18),dataLength);assert.equal(u32(offset+22),dataLength);assert.equal(u16(offset+26),length);assert.equal(u16(offset+28),0);
    assert.deepEqual(bytes.slice(offset+30,offset+30+length),nameBytes);
    const dataStart=offset+30+length;localEnd=dataStart+dataLength;out.push({name,data:bytes.slice(dataStart,localEnd)});at+=46+length;
  }
  assert.equal(at,end);assert.equal(localEnd,start);return out;
}

test('one PNG returns the exact original Blob and Unicode filename for one direct download',async()=>{
  const file=Object.freeze(image('生日 快乐👩‍💻.PNG')),files=Object.freeze([file]);
  const output=await prepareLogoImageDownload(files);
  assert.equal(output.blob,file.blob);assert.equal(output.name,file.name);assert.deepEqual(Buffer.from(await output.blob.arrayBuffer()),png);
});

test('multiple PNGs produce stored ZIP entries with exact UTF-8 names, binary payloads and directory offsets',async()=>{
  const names=['万豪中餐厅-01.png','祝您生日快-02.png','乐👩‍💻 e\u0301-03.png'],files=Object.freeze(names.map(name=>Object.freeze(image(name))));
  const output=await prepareLogoImageDownload(files);
  assert.equal(output.name,'彩色LOGO.zip');assert.equal(output.blob.type,'application/zip');
  const entries=zipEntries(new Uint8Array(await output.blob.arrayBuffer()));
  assert.deepEqual(entries.map(entry=>entry.name),names);
  for(const entry of entries)assert.deepEqual(Buffer.from(entry.data),png);
});

const unzipCheck=spawnSync('unzip',['-v']);
test('a system ZIP reader validates every CRC and extracts all original PNG bytes',{skip:unzipCheck.error?.code==='ENOENT'},async()=>{
  const files=[image('万豪中餐厅.png'),image('祝您生日快.png'),image('乐👩‍💻.png')],{blob}=await prepareLogoImageDownload(files),directory=await mkdtemp(join(tmpdir(),'logo-png-zip-'));
  try{
    const archive=join(directory,'logos.zip'),output=join(directory,'extracted');await writeFile(archive,Buffer.from(await blob.arrayBuffer()));
    execFileSync('unzip',['-t',archive],{stdio:'pipe'});execFileSync('unzip',['-qq',archive,'-d',output],{stdio:'pipe'});
    for(const file of files)assert.deepEqual(await readFile(join(output,file.name)),Buffer.from(await file.blob.arrayBuffer()));
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('empty, malformed, non-PNG and oversized inputs fail before producing a download',async()=>{
  for(const files of[undefined,null,{},[],Array(65536).fill(image()),[null],[{}],[{name:'a.png',blob:png}],[image('a.png',[])]])await assert.rejects(prepareLogoImageDownload(files),TypeError);
  await assert.rejects(prepareLogoImageDownload([image('a.png','plain text pretending to be PNG')]),/PNG/);
  await assert.rejects(prepareLogoImageDownload([image('a.png'),image('b.png','not a PNG')]),/PNG/);
  await assert.rejects(prepareLogoImageDownload([image('a.png',png,'text/plain')]),/PNG/);
  const excessive=new class extends Blob{get size(){return 0xffffffff;}}([png],{type:'image/png'});
  await assert.rejects(prepareLogoImageDownload([{name:'a.png',blob:excessive},image('b.png')]),/ZIP 上限/);
  await assert.rejects(prepareLogoImageDownload([image('字'.repeat(22000)+'.png')]),/名称过长/);
  const untyped=image('原图.png',png,'');assert.equal((await prepareLogoImageDownload([untyped])).blob,untyped.blob);
});

test('path traversal, invalid portable basenames and Unicode-equivalent duplicate names are rejected',async()=>{
  for(const name of['../a.png','folder/a.png','..\\a.png','C:\\a.png','/a.png','a\u0000.png','a\n.png','a:b.png','a?.png','CON.png','LPT1.png',' a.png','a.png ','.png','a.jpg','x\ud800.png'])await assert.rejects(prepareLogoImageDownload([image(name)]),/名称无效/);
  for(const names of[['same.png','same.png'],['Logo.PNG','logo.png'],['é.png','e\u0301.png']])await assert.rejects(prepareLogoImageDownload(names.map(name=>image(name))),/名称重复/);
});
