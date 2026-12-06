/** Compact controls for editable combinations; the app owns design mutations. */
export function createSelectionEditor({getState,onAction,onError}) {
  const toolbar=document.querySelector('.editor-tools');
  const actions=document.createElement('span');actions.className='selection-quick-actions';
  actions.innerHTML='<button id="undoDesign" class="editor-tool-button" type="button" title="撤销设计修改（Ctrl+Z / ⌘Z）">撤销</button><button id="redoDesign" class="editor-tool-button" type="button" title="重做设计修改（Ctrl+Shift+Z / ⌘Shift+Z）">重做</button><button id="duplicateArtwork" class="editor-tool-button" type="button" title="复制选中的文字或图案（Ctrl+D / ⌘D）">复制对象</button>';
  toolbar.querySelector('.editor-tool-help')?.before(actions);
  const panel=document.createElement('details');panel.className='selection-controls';panel.id='selectionControls';
  panel.innerHTML='<summary>组合编辑 <span id="selectionSummary"></span></summary><div class="selection-control-body"><div class="selection-buttons"><button id="groupArtwork" type="button" class="editor-tool-button">组合</button><button id="ungroupArtwork" type="button" class="editor-tool-button">取消组合</button><span>Shift 点选多个对象；组合后点击任意成员选中整组。</span></div><div class="selection-fields"><label>组合宽 mm<input id="selectionWidth" type="number" min="0.1" max="1000" step="0.1"></label><label>组合高 mm<input id="selectionHeight" type="number" min="0.1" max="1000" step="0.1"></label><label>整体旋转 °<span class="selection-rotation"><input id="selectionRotation" type="number" min="-180" max="180" step="1" value="15"><button id="rotateSelection" type="button" class="editor-tool-button">旋转</button></span></label></div><div class="selection-align" role="group" aria-label="对象之间对齐"><button type="button" data-align="left">左对齐</button><button type="button" data-align="centerX">水平居中</button><button type="button" data-align="right">右对齐</button><button type="button" data-align="top">顶对齐</button><button type="button" data-align="centerY">垂直居中</button><button type="button" data-align="bottom">底对齐</button></div><p>宽高按当前组合外框等比缩放；旋转按填写角度转动。辅助选框不进入效果图和生产文件。</p></div>';
  toolbar.after(panel);
  const $=id=>panel.querySelector('#'+id)||actions.querySelector('#'+id);
  const act=(name,value)=>{try{Promise.resolve(onAction(name,value)).catch(onError);}catch(error){onError(error);}};
  for(const [id,name] of [['undoDesign','undo'],['redoDesign','redo'],['duplicateArtwork','duplicate'],['groupArtwork','group'],['ungroupArtwork','ungroup']])$(id).onclick=()=>act(name);
  for(const [id,axis] of [['selectionWidth','width'],['selectionHeight','height']])$(id).onchange=()=>act('size',{axis,value:Number($(id).value)});
  $('rotateSelection').onclick=()=>act('rotate',Number($('selectionRotation').value));
  panel.querySelectorAll('[data-align]').forEach(button=>button.onclick=()=>act('align',button.dataset.align));
  document.addEventListener('pointerdown',event=>{if(panel.open&&!panel.contains(event.target))panel.open=false;});
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'&&panel.open){panel.open=false;event.stopPropagation();panel.querySelector('summary').focus();}});
  function sync(){
    const s=getState(),count=s.count||0,disabled=!!s.busy||!count;
    $('undoDesign').disabled=!!s.busy||!s.canUndo;$('redoDesign').disabled=!!s.busy||!s.canRedo;$('duplicateArtwork').disabled=disabled||!s.canDuplicate;
    $('groupArtwork').disabled=disabled||count<2||!!s.sameGroup;$('ungroupArtwork').disabled=disabled||!s.hasGroup;
    $('selectionSummary').textContent=count?`${count} 个对象${s.sameGroup?' · 已组合':''}`:'选择文字或图案';
    for(const [id,key] of [['selectionWidth','width'],['selectionHeight','height']]){const input=$(id);input.disabled=disabled||count<2||!s.bounds;if(document.activeElement!==input)input.value=s.bounds?String(Math.round(s.bounds[key]*100)/100):'';}
    $('selectionRotation').disabled=disabled||count<2;$('rotateSelection').disabled=disabled||count<2||!s.bounds;
    for(const button of panel.querySelectorAll('[data-align]'))button.disabled=disabled||count<2||!s.bounds;
  }
  return {sync};
}
