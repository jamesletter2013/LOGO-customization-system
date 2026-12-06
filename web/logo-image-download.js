const ZIP_LIMIT=0xffffffff,COUNT_LIMIT=0xffff,UTF8_FLAG=0x0800;
const PNG_SIGNATURE=[137,80,78,71,13,10,26,10];
const encoder=new TextEncoder();
const crcTable=Uint32Array.from({length:256},(_,index)=>{
  let value=index;
  for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;
  return value>>>0;
});
function crc32(bytes){
  let value=0xffffffff;
  for(const byte of bytes)value=crcTable[(value^byte)&255]^(value>>>8);
  return(value^0xffffffff)>>>0;
}
function invalid(message){throw new TypeError(message);}
function validateFiles(files){
  if(!Array.isArray(files)||!files.length||files.length>COUNT_LIMIT)invalid('请选择有效的 LOGO PNG 图片，图片数量应在1到65535张之间。');
  const names=new Set();let archiveSize=22;
  return files.map(file=>{
    if(!file||typeof file!=='object'||!(file.blob instanceof Blob))invalid('LOGO 图片必须是 PNG Blob。');
    const {name,blob}=file;
    if(typeof name!=='string'||name!==name.trim()||!/^.+\.png$/iu.test(name)||/[\x00-\x1f\x7f/\\:<>"|?*]/u.test(name)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[ .]|$)/iu.test(name)||Array.from(name).some(char=>{const cp=char.codePointAt(0);return cp>=0xd800&&cp<=0xdfff;}))invalid('LOGO 图片名称无效，请使用不含路径的 PNG 文件名。');
    const key=name.normalize('NFC').toLowerCase(),bytes=encoder.encode(name);
    if(names.has(key))invalid('LOGO 图片名称重复，请为每张图片使用不同名称。');
    names.add(key);
    if(bytes.length>COUNT_LIMIT)invalid('LOGO 图片名称过长。');
    if(!Number.isInteger(blob.size)||blob.size<PNG_SIGNATURE.length||blob.size>ZIP_LIMIT||blob.type&&blob.type!=='image/png')invalid('LOGO 图片必须是有效的 PNG 文件。');
    archiveSize+=30+bytes.length+blob.size+46+bytes.length;
    if(archiveSize>ZIP_LIMIT)throw new RangeError('LOGO 图片总大小超出 ZIP 上限，请减少图片数量。');
    return{name,blob,nameBytes:bytes};
  });
}
function checkPng(bytes){
  if(!PNG_SIGNATURE.every((byte,index)=>bytes[index]===byte))invalid('LOGO 图片必须是有效的 PNG 文件。');
}
function localHeader(size,checksum,nameLength){
  const bytes=new Uint8Array(30),view=new DataView(bytes.buffer);
  view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,UTF8_FLAG,true);
  view.setUint16(12,33,true); // 1980-01-01, a valid deterministic DOS date.
  view.setUint32(14,checksum,true);view.setUint32(18,size,true);view.setUint32(22,size,true);view.setUint16(26,nameLength,true);
  return bytes;
}
function centralHeader(size,checksum,nameLength,offset){
  const bytes=new Uint8Array(46),view=new DataView(bytes.buffer);
  // Unix origin also keeps Apple's ZIP reader from converting UTF-8 names
  // through a DOS code page despite the language encoding flag.
  view.setUint32(0,0x02014b50,true);view.setUint16(4,0x0314,true);view.setUint16(6,20,true);view.setUint16(8,UTF8_FLAG,true);
  view.setUint16(14,33,true);view.setUint32(16,checksum,true);view.setUint32(20,size,true);view.setUint32(24,size,true);
  view.setUint16(28,nameLength,true);view.setUint32(38,0x81a40000,true);view.setUint32(42,offset,true);
  return bytes;
}

/** Prepare one browser download. PNG bytes and their individual sizes stay
 * unchanged; multiple images become separate UTF-8 named entries in a ZIP.
 * This function creates no URLs, clicks, project writes or customer records.
 */
export async function prepareLogoImageDownload(files){
  const entries=validateFiles(files);
  if(entries.length===1){
    const {blob,name}=entries[0];checkPng(new Uint8Array(await blob.slice(0,8).arrayBuffer()));
    return{blob,name};
  }
  const chunks=[],central=[];let offset=0,directorySize=0;
  for(const {blob,nameBytes} of entries){
    const data=new Uint8Array(await blob.arrayBuffer());checkPng(data);
    if(data.length!==blob.size)invalid('LOGO 图片数据长度无效。');
    const checksum=crc32(data),local=localHeader(data.length,checksum,nameBytes.length),directory=centralHeader(data.length,checksum,nameBytes.length,offset);
    chunks.push(local,nameBytes,blob);central.push(directory,nameBytes);
    offset+=local.length+nameBytes.length+data.length;directorySize+=directory.length+nameBytes.length;
  }
  const end=new Uint8Array(22),view=new DataView(end.buffer);
  view.setUint32(0,0x06054b50,true);view.setUint16(8,entries.length,true);view.setUint16(10,entries.length,true);
  view.setUint32(12,directorySize,true);view.setUint32(16,offset,true);
  return{blob:new Blob([...chunks,...central,end],{type:'application/zip'}),name:'彩色LOGO.zip'};
}
