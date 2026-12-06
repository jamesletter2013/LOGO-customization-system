/** Read-only control for preparing and recording the current transparent LOGO PNGs. */
export function createLogoImageExportPanel({getState,prepare,onRecord,onError=()=>{},root=document}){
  const button=root.querySelector('#recordColorLogo');
  const status=root.querySelector('#logoImageExportStatus');
  if(!button||!status)throw new Error('彩色 LOGO 记录控件未就绪。');
  if(typeof getState!=='function'||typeof prepare!=='function'||typeof onRecord!=='function')throw new TypeError('彩色 LOGO 记录控件缺少回调。');

  const unset=Symbol('unset');
  let key=unset,destroyed=false,pending=null,errorMessage='';

  function paint(state){
    button.disabled=destroyed||Boolean(state.busy)||!state.hasArtwork||Boolean(pending);
    button.setAttribute('aria-busy',String(Boolean(state.busy)||Boolean(pending)));
    status.textContent=pending?'正在记录…':errorMessage;
  }
  function sync(){
    if(destroyed)return;
    const state=getState();
    if(state.key!==key){
      key=state.key;pending=null;errorMessage='';
    }
    paint(state);
    return state;
  }
  function current(request){
    const state=sync();
    return state&&pending===request&&state.key===request.key?state:null;
  }
  function report(error){
    try{Promise.resolve(onError(error)).catch(()=>{});}catch{}
  }
  async function record(){
    const state=sync();
    if(!state||state.busy||!state.hasArtwork||pending)return;
    const request={key:state.key};
    pending=request;errorMessage='';paint(state);
    try{
      const files=await prepare();
      const latest=current(request);
      if(!latest)return;
      if(latest.busy||!latest.hasArtwork){pending=null;paint(latest);return;}
      if(!Array.isArray(files)||!files.length||files.some(file=>!file?.blob||typeof file.blob.arrayBuffer!=='function'||typeof file.name!=='string'||!file.name))throw new Error('没有可记录的 LOGO 图片。');
      await onRecord(files);
      if(!current(request))return;
      pending=null;errorMessage='';sync();
    }catch(error){
      if(!current(request))return;
      pending=null;errorMessage='记录失败，请重试。';sync();report(error);
    }
  }
  button.addEventListener('click',record);
  sync();
  return {
    sync,
    destroy(){
      if(destroyed)return;
      destroyed=true;pending=null;
      button.removeEventListener('click',record);
      button.disabled=true;button.setAttribute('aria-busy','false');status.textContent='';
    }
  };
}
