const encoder=new TextEncoder(),limit=0xffffffff;
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let bit=0;bit<8;bit++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let c=limit;for(const byte of bytes)c=crcTable[(c^byte)&255]^(c>>>8);return(c^limit)>>>0;}
function safeName(name,extension){return typeof name==='string'&&name===name.trim()&&name.length<=255&&extension.test(name)&&!/[\\/:*?"<>|\x00-\x1f\x7f]/.test(name)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[ .]|$)/i.test(name)&&!Array.from(name).some(c=>{const n=c.codePointAt(0);return n>=0xd800&&n<=0xdfff;});}

/** Package frozen per-product PLTs without reading the live editor. */
export function preparePltArchiveDownload(archive){
  if(!archive||!safeName(archive.filename,/^.+\.zip$/i)||!Array.isArray(archive.files)||archive.files.length<1||archive.files.length>50)throw new Error('客户 PLT 归档无效。');
  const names=new Set(),chunks=[],directory=[];let offset=0,directorySize=0;
  for(const file of archive.files){
    if(!file||!safeName(file.filename,/^.+\.plt$/i)||typeof file.text!=='string'||!file.text.startsWith('IN;')||file.text.trim().length<=3)throw new Error('归档中存在无效的 PLT 文件。');
    const key=file.filename.normalize('NFC').toLowerCase();if(names.has(key))throw new Error('归档中的 PLT 文件名重复。');names.add(key);
    const name=encoder.encode(file.filename),data=encoder.encode(file.text),crc=crc32(data);
    if(name.length>65535||offset+30+name.length+data.length>limit)throw new Error('客户 PLT 归档超出 ZIP 大小限制。');
    const local=new Uint8Array(30),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x0800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,name.length,true);
    const central=new Uint8Array(46),c=new DataView(central.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,0x0314,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(38,0x81a40000,true);c.setUint32(42,offset,true);
    chunks.push(local,name,data);directory.push(central,name);offset+=local.length+name.length+data.length;directorySize+=central.length+name.length;
  }
  if(offset+directorySize+22>limit)throw new Error('客户 PLT 归档超出 ZIP 大小限制。');
  const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,archive.files.length,true);v.setUint16(10,archive.files.length,true);v.setUint32(12,directorySize,true);v.setUint32(16,offset,true);
  return {blob:new Blob([...chunks,...directory,end],{type:'application/zip'}),name:archive.filename};
}
