import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateFontCatalog,validateCoverage} from '../web/font-catalog.js';

const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const MAX_CATALOG_BYTES=250000;

/** The menu keeps every face and all metadata. Coverage is loaded only after
 * choosing a face; its URL is relative to web/text-logo.js, not this index. */
export function compactFontCatalog(input){
  validateFontCatalog(input);
  const coverages=new Map();
  const fonts=input.fonts.map(font=>{
    const {coverage,...metadata}=font;
    if(coverage===undefined)return metadata;
    const encoded=JSON.stringify(validateCoverage(coverage))+'\n',previous=coverages.get(font.sha256);
    if(previous!==undefined&&previous!==encoded)throw new Error('同一字体文件的字形覆盖信息不一致：'+font.sha256);
    coverages.set(font.sha256,encoded);
    return {...metadata,coverageUrl:'assets/fonts/coverage/'+font.sha256+'.json'};
  });
  const catalog={...input,fonts};validateFontCatalog(catalog);
  if(Buffer.byteLength(JSON.stringify(catalog)+'\n')>=MAX_CATALOG_BYTES)throw new Error('字体菜单清单必须小于250KB');
  return{catalog,coverages};
}

export async function buildTextFontIndex({sourceDirectory=path.join(project,'web')}={}){
  const fontDirectory=path.join(sourceDirectory,'assets/fonts'),input=JSON.parse(await readFile(path.join(fontDirectory,'manifest.json'),'utf8')),
    {catalog,coverages}=compactFontCatalog(input),encoded=JSON.stringify(catalog)+'\n';
  // Validate the complete plan before creating or replacing public assets.
  await mkdir(path.join(fontDirectory,'coverage'),{recursive:true});
  for(const [sha,coverage]of [...coverages].sort(([a],[b])=>a.localeCompare(b)))await writeFile(path.join(fontDirectory,'coverage',sha+'.json'),coverage);
  await writeFile(path.join(fontDirectory,'catalog-index.json'),encoded);
  return{fonts:catalog.fonts.length,coverageFiles:coverages.size,catalogBytes:Buffer.byteLength(encoded),coverageBytes:[...coverages.values()].reduce((total,text)=>total+Buffer.byteLength(text),0)};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  buildTextFontIndex().then(report=>console.log(JSON.stringify(report))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
