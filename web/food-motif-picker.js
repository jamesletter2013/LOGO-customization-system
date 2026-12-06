import {FOOD_MOTIF_CATEGORIES,FOOD_MOTIFS,foodMotifSvg} from './food-motifs.js?v=8e0451d8c0be';

let pickerSequence=0;

/** A native dialog keeps keyboard focus inside the pattern library. */
export function createFoodMotifPicker({onChoose,onError=()=>{}}={}){
  if(typeof onChoose!=='function')throw new Error('缺少图案选择处理');
  const make=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const dialog=make('dialog','food-motif-dialog');
  const title=make('h2','food-motif-title',`餐饮小图案 · ${FOOD_MOTIFS.length}款`);title.id=`food-motif-title-${++pickerSequence}`;
  dialog.setAttribute('aria-labelledby',title.id);
  const head=make('div','food-motif-head'),search=make('input','food-motif-search');
  search.type='search';search.placeholder='搜索图案';search.setAttribute('aria-label','搜索餐饮图案');
  const dismiss=make('button','food-motif-close','×');dismiss.type='button';dismiss.setAttribute('aria-label','关闭餐饮图案库');
  head.append(title,search,dismiss);
  const filters=make('div','food-motif-filters'),categoryLabel=make('label','food-motif-category-label','餐饮场景'),categorySelect=make('select','food-motif-category-select');
  categorySelect.id=`food-motif-category-${pickerSequence}`;categoryLabel.htmlFor=categorySelect.id;categorySelect.setAttribute('aria-label','选择餐饮场景');
  const counts=new Map(FOOD_MOTIF_CATEGORIES.map(item=>[item.id,FOOD_MOTIFS.filter(motif=>motif.category===item.id).length]));
  for(const item of [{id:'',name:'全部场景'},...FOOD_MOTIF_CATEGORIES]){const option=make('option','',`${item.name} · ${item.id?counts.get(item.id):FOOD_MOTIFS.length}款`);option.value=item.id;categorySelect.append(option);}
  filters.append(categoryLabel,categorySelect,make('span','food-motif-scroll-hint','向下滚动查看更多图案'));
  const grid=make('div','food-motif-grid');grid.setAttribute('aria-label','可选餐饮图案');grid.tabIndex=0;
  const status=make('p','food-motif-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.hidden=true;
  const results=make('p','food-motif-results');results.setAttribute('role','status');results.setAttribute('aria-live','polite');
  const toolbar=make('div','food-motif-toolbar'),footer=make('div','food-motif-footer');toolbar.append(head,filters);footer.append(results,status);
  dialog.append(toolbar,grid,footer);document.body.append(dialog);
  const previewMarkup=new Map();
  let category='',token=null,applying=false,session=0,opener=null;
  function fillPreview(preview){const id=preview.dataset.motifId;if(!previewMarkup.has(id))previewMarkup.set(id,foodMotifSvg(id));preview.innerHTML=previewMarkup.get(id);}
  // Only build vector previews near the visible rows; a 1000-item library must
  // not union every contour before the user can change scene or start typing.
  const observer=typeof globalThis.IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){fillPreview(entry.target);observer.unobserve(entry.target);}
  },{root:grid,rootMargin:'160px 0px'}):null;
  function controlsDisabled(value){dialog.querySelectorAll('button,input,select').forEach(node=>{node.disabled=value;});dialog.setAttribute('aria-busy',String(value));}
  function render(){
    observer?.disconnect();
    const query=search.value.trim().normalize('NFKC').toLocaleLowerCase();
    categorySelect.value=category;
    const visible=FOOD_MOTIFS.filter(item=>{
      if(category&&item.category!==category)return false;
      const categoryName=FOOD_MOTIF_CATEGORIES.find(entry=>entry.id===item.category)?.name||'';
      const terms=[item.name,categoryName,...(Array.isArray(item.keywords)?item.keywords:[item.keywords||''])].join(' ').normalize('NFKC').toLocaleLowerCase();
      return !query||terms.includes(query);
    });
    grid.replaceChildren(...visible.map(item=>{
      const button=make('button','food-motif-card');button.type='button';button.dataset.motifId=item.id;button.setAttribute('aria-label',`添加${item.name}`);
      const preview=make('span','food-motif-preview');preview.setAttribute('aria-hidden','true');preview.dataset.motifId=item.id;
      if(previewMarkup.has(item.id))preview.innerHTML=previewMarkup.get(item.id);else if(observer)observer.observe(preview);else fillPreview(preview);
      button.append(preview,make('span','food-motif-name',item.name));button.onclick=()=>choose(item.id);return button;
    }));
    if(!visible.length){
      const empty=make('div','food-motif-empty'),message=make('p','','没有找到图案'),reset=make('button','food-motif-reset','清除筛选');reset.type='button';
      reset.onclick=()=>{if(applying)return;category='';search.value='';render();search.focus();};empty.append(message,reset);grid.append(empty);
    }
    results.textContent=`${category?FOOD_MOTIF_CATEGORIES.find(item=>item.id===category).name:'全部场景'} · ${visible.length}款 / 共${FOOD_MOTIFS.length}款`;
    grid.scrollTop=0;dialog.scrollTop=0;controlsDisabled(applying);
  }
  async function choose(id){
    if(applying||!dialog.open)return;
    const current=session,payload={id,token};applying=true;status.hidden=true;controlsDisabled(true);
    try{
      await onChoose(payload);
      if(current!==session)return;
      finishClose();
    }catch(error){
      if(current!==session)return;
      status.textContent=error?.message||'图案添加失败，请重试';status.hidden=false;onError(error);
    }finally{
      if(current===session){applying=false;controlsDisabled(false);}
    }
  }
  function finishClose(){
    if(!dialog.open)return;
    session++;token=null;applying=false;observer?.disconnect();dialog.close();controlsDisabled(false);
    if(opener?.isConnected!==false)opener?.focus?.();opener=null;
  }
  search.addEventListener('input',()=>{if(!applying)render();});
  categorySelect.addEventListener('change',()=>{if(!applying){category=categorySelect.value;render();}});
  dismiss.onclick=()=>{if(!applying)finishClose();};
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!applying)finishClose();});
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog||applying)return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)finishClose();
  });
  return {
    open(options={}){
      if(applying)return false;
      if(!dialog.open)opener=document.activeElement;
      session++;token=options.token??null;category='';search.value='';status.hidden=true;render();
      if(!dialog.open)dialog.showModal();dialog.scrollTop=0;search.focus();return true;
    },
    close:finishClose,
    destroy(){finishClose();observer?.disconnect();dialog.remove();},
  };
}
