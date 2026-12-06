export function validateProductName(value){
  const name=typeof value==='string'?value.trim():'';
  if(!name||[...name].length>60||/[\u0000-\u001f\u007f]/.test(name))throw new Error('请填写1至60个字符的名称，不要使用换行。');
  return name;
}

async function nameRequest(options={}){
  const response=await fetch('./api/product-names',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),...options});
  let value;try{value=await response.json();}catch{throw new Error('名称服务暂不可用，请稍后重试。');}
  if(!response.ok){const error=new Error(value?.error||'名称保存失败，请稍后重试。');error.status=response.status;throw error;}
  return value;
}

export async function loadProductNames(){
  const result=await nameRequest();
  if(!Array.isArray(result.names)||result.names.length>10000||typeof result.canEdit!=='boolean')throw new Error('服务器名称数据无效。');
  return result;
}

export async function saveProductName(productId,name,revision=0){
  const result=await nameRequest({method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({productId,name:validateProductName(name),revision})});
  const record=result.record;
  if(record?.productId!==productId||record.name!==validateProductName(name)||!Number.isSafeInteger(record.revision)||record.revision<=revision)throw new Error('名称保存结果无效，请重新打开窗口核对。');
  return record;
}

/** Change display labels only. Keep stable IDs, real SKUs, photos and original
 * names searchable; server names never become a replacement product identity. */
export function applyProductNames(products,names){
  const known=new Map((names||[]).filter(row=>row&&typeof row.productId==='string').map(row=>[row.productId,row]));
  return products.map(product=>{
    const row=known.get(product.id);if(!row)return product;
    let name;try{name=validateProductName(row.name);}catch{return product;}
    if(!Number.isSafeInteger(row.revision)||row.revision<1)return product;
    const originalName=product.originalName||product.name;
    return{...product,originalName,name,displayName:name,nameRevision:row.revision,
      sourceAliases:[...new Set([...(product.sourceAliases||[]),originalName].filter(Boolean))]};
  });
}

export function createProductNameEditor({onSave,onError=()=>{}}){
  const dialog=document.createElement('dialog');dialog.id='productNameDialog';dialog.className='product-name-dialog';
  dialog.innerHTML=`<form><div class="dialog-head"><h2 id="productNameHeading">修改产品名称</h2><button class="btn btn-quiet" type="button" data-close aria-label="关闭修改名称">关闭</button></div><p class="muted" data-source></p><label for="productNameInput">产品名称<input id="productNameInput" name="productName" type="text" maxlength="60" required autocomplete="off"></label><p class="muted" data-hint></p><p data-status role="status" aria-live="polite"></p><a class="btn btn-secondary" data-login href="/signin-with-chatgpt?return_to=%2F" target="_top" hidden>登录后修改名称</a><div class="product-name-actions"><button class="btn btn-secondary" type="button" data-cancel>取消</button><button class="btn btn-primary" type="submit" data-save>保存名称</button></div></form>`;
  dialog.setAttribute('aria-labelledby','productNameHeading');document.body.append(dialog);
  const input=dialog.querySelector('input'),save=dialog.querySelector('[data-save]'),status=dialog.querySelector('[data-status]');
  let target=null,busy=false;
  const close=()=>{if(!busy)dialog.close();};
  dialog.querySelector('[data-close]').onclick=close;dialog.querySelector('[data-cancel]').onclick=close;
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();if(busy||!target||save.disabled)return;
    try{
      const name=validateProductName(input.value);busy=true;input.disabled=true;save.disabled=true;save.textContent='正在保存…';status.textContent='';
      await onSave(target.product,name,target.local);dialog.close();
    }catch(error){status.textContent=error.message||'保存失败，请重试。';status.className='error';onError(error);}
    finally{busy=false;input.disabled=false;save.disabled=false;save.textContent='保存名称';}
  };
  return{open(product,{local=false,canEdit=false,requiresSignIn=false}={}){
    if(busy)return;target={product,local};input.value=product.name||'';status.textContent='';status.className='';
    const allowed=local||canEdit;input.disabled=!allowed;save.disabled=!allowed;save.hidden=!allowed;
    dialog.querySelector('[data-login]').hidden=local||!requiresSignIn;
    dialog.querySelector('[data-source]').textContent=product.sku?`货号：${product.sku}`:product.sourceFile||'';
    dialog.querySelector('[data-hint]').textContent=local?'此模板保存在本机，改名将保存到当前浏览器。':allowed?'名称将保存到服务器，其他设备打开后也会使用新名称。货号和原文件名保留。':requiresSignIn?'请登录站点所有者账号后修改共享图库名称。':'只有站点所有者可以修改共享图库名称。';
    dialog.showModal();if(allowed){input.focus();input.select();}
  }};
}
