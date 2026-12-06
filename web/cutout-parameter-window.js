// A modeless inspector in the modal's top layer. Only the inspector moves;
// the editor's layout, image coordinates and editing state are untouched.
export function createCutoutParameterWindow({dialog,trigger,panel,handle,closeButton,canOpen=()=>dialog.open}) {
  const win=panel.ownerDocument?.defaultView||globalThis;
  const summary=trigger.querySelector?.('summary');
  let shown=false,position=null,drag=null,usePopover=typeof panel.showPopover==='function';
  if(!usePopover)panel.removeAttribute?.('popover');
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  const viewport=()=>({width:Math.max(1,win.innerWidth||1024),height:Math.max(1,win.innerHeight||768)});
  const rect=el=>el.getBoundingClientRect?.()||{left:0,top:0,width:360,height:560,right:360,bottom:560};
  function place(initial=false) {
    if(!shown)return;
    const v=viewport(),r=rect(panel),margin=Math.min(12,v.width/4,v.height/4);
    const width=Number.isFinite(r.width)&&r.width>0?r.width:Math.min(360,v.width-margin*2);
    const height=Number.isFinite(r.height)&&r.height>0?r.height:Math.min(560,v.height-margin*2);
    if(initial||!position){
      const main=rect(dialog),right=Number.isFinite(main.right)?main.right:main.left+main.width;
      let left=v.width-width-margin;
      if(v.width-right>=width+margin*2)left=right+margin;
      else if(main.left>=width+margin*2)left=main.left-width-margin;
      position={left,top:Math.max(margin,(main.top||0)+44)};
    }
    position.left=clamp(position.left,margin,Math.max(margin,v.width-width-margin));
    position.top=clamp(position.top,margin,Math.max(margin,v.height-height-margin));
    panel.style.left=position.left+'px';panel.style.top=position.top+'px';
  }
  function finishDrag() {
    const old=drag;drag=null;
    if(old)try{handle.releasePointerCapture?.(old.id);}catch{}
  }
  function close({focus=false}={}) {
    finishDrag();shown=false;trigger.open=false;
    if(usePopover)try{panel.hidePopover?.();}catch{}
    panel.hidden=true;
    if(focus&&dialog.open)summary?.focus?.({preventScroll:true});
  }
  function sync() {
    if(!trigger.open||!canOpen()){close();return;}
    if(shown){place();return;}
    panel.hidden=false;
    if(usePopover)try{panel.showPopover();}catch{
      if(!trigger.open||!canOpen()){close();return;}
      // Older engines may expose a partial implementation. The fixed-position
      // fallback remains inside the active modal, so it is not made inert.
      usePopover=false;panel.removeAttribute?.('popover');
    }
    shown=true;place(!position);
  }
  function reset() {
    close();position=null;panel.style.left='';panel.style.top='';
    const body=panel.querySelector?.('.cutout-advanced-body');
    for(const el of [panel,body])if(el){el.scrollTo?.({top:0,left:0,behavior:'instant'});el.scrollTop=0;el.scrollLeft=0;}
  }
  trigger.addEventListener('toggle',sync);
  closeButton.addEventListener('click',()=>close({focus:true}));
  // A queued close event from the last session must not close a new session.
  dialog.addEventListener('close',()=>{if(!dialog.open)close();});
  dialog.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||!trigger.open||!dialog.open)return;
    e.preventDefault();e.stopImmediatePropagation?.();close({focus:true});
  },true);
  dialog.addEventListener('cancel',e=>{
    if(!trigger.open)return;e.preventDefault();e.stopImmediatePropagation?.();close({focus:true});
  });
  handle.addEventListener('pointerdown',e=>{
    if(!shown||e.button!==0||e.target===closeButton||closeButton.contains?.(e.target)||e.target?.closest?.('button,input,select,textarea,a'))return;
    const r=rect(panel);drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};
    e.preventDefault();e.stopPropagation?.();try{handle.setPointerCapture?.(e.pointerId);}catch{}
  });
  handle.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    e.preventDefault();e.stopPropagation?.();
    position={left:drag.left+e.clientX-drag.x,top:drag.top+e.clientY-drag.y};place();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,e=>{
    if(!drag||e.pointerId!==drag.id)return;e.stopPropagation?.();finishDrag();
  });
  win.addEventListener?.('resize',()=>{if(shown)place();});
  panel.addEventListener('toggle',e=>{
    if(e.newState!=='closed'||!shown)return;
    // hidePopover's notification may arrive after a different editing session
    // has already shown the same element again. Read its current native state.
    try{if(usePopover&&panel.matches?.(':popover-open'))return;}catch{}
    shown=false;trigger.open=false;panel.hidden=true;finishDrag();
  });
  panel.hidden=true;
  return {sync,close,reset};
}
