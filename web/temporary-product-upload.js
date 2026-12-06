/** Import a product photo as a canvas background without opening an editor. */
export function createTemporaryProductUpload({anchor,input,getState,readImage,onUse,onError,canReceivePaste=()=>true}) {
  let pending=false,hovering=false;
  const editable=el=>el?.isContentEditable||el?.matches?.('input,textarea,select,[role="textbox"]');
  const supported=file=>['image/png','image/jpeg','image/webp'].includes(file?.type);
  const imageFile=data=>Array.from(data?.items||[]).filter(item=>item.kind==='file'&&supported(item)).map(item=>item.getAsFile()).find(supported)||Array.from(data?.files||[]).find(supported);
  async function upload(file){
    const state=getState();
    if(!file||pending||state.busy||state.hidden)return;
    const projectId=state.projectId;pending=true;anchor.disabled=true;input.disabled=true;anchor.setAttribute('aria-busy','true');
    try{
      const imageDataUrl=await readImage(file),current=getState();
      if(current.projectId!==projectId||current.busy||current.hidden)return;
      const name=String(file.name||'临时商品').replace(/\.[^.]+$/,'').trim().slice(0,60)||'临时商品';
      await onUse({imageDataUrl,name});
    }catch(error){onError(error);}
    finally{pending=false;anchor.disabled=!!getState().busy;input.disabled=false;anchor.removeAttribute('aria-busy');}
  }
  anchor.onclick=()=>{if(!pending&&!getState().busy&&!getState().hidden){input.value='';input.click();}};
  input.onchange=event=>{const file=event.target.files?.[0];event.target.value='';return upload(file);};
  anchor.addEventListener('pointerenter',()=>{hovering=true;});
  anchor.addEventListener('pointerleave',()=>{hovering=false;});
  window.addEventListener('blur',()=>{hovering=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Tab')hovering=false;},true);
  document.addEventListener('paste',event=>{
    const state=getState();
    if(event.defaultPrevented||state.busy||state.hidden||document.querySelector('dialog[open]')||!canReceivePaste(event))return;
    if(editable(event.target)||editable(document.activeElement))return;
    if(!hovering&&!anchor.contains(event.target)&&!anchor.contains(document.activeElement))return;
    const file=imageFile(event.clipboardData);if(!file)return;
    event.preventDefault();event.stopPropagation();void upload(file);
  },true);
  for(const type of ['dragenter','dragover'])anchor.addEventListener(type,event=>{event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='copy';});
  anchor.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();void upload(imageFile(event.dataTransfer));});
  return {upload,get busy(){return pending;}};
}
