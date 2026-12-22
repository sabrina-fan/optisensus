// Editor backups do not authorize generation or change the saved task plan.
let editorBaseline='',editorRestoring=false,editorTimer=null,editorServerTimer=null,editorStarted=false;
let editorLastSnapshot='',editorConflict=null,editorQueue=Promise.resolve(),editorTask=null;
const editorKey=id=>'talking-editor-draft-v1:'+id;
function editorRead(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function editorWrite(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}}
function editorBase(t){return JSON.stringify([t.round_key,t.script,t.name,t.assets,t.wardrobe,t.scene,t.shooting_mode,t.speed,t.budget,t.duration_source,t.expected_seconds,t.production_mode,t.tour_settings,t.segments.map(s=>s.prompt_override?[s.text,s.duration,s.tour,s.prompt_override]:[s.text,s.duration,s.tour])])}
function editorNote(text,conflict=false){
 let panel=$('editorDraftStatus');if(!panel){panel=document.createElement('div');panel.id='editorDraftStatus';panel.className='note';panel.setAttribute('role','status');$('script').after(panel)}
 panel.textContent=text;
 if(conflict){const b=document.createElement('button');b.type='button';b.textContent='查看并恢复编辑草稿';b.onclick=()=>restoreConflictingDraft();panel.append(document.createElement('br'),b)}
}
function editorControl(node){return node.type==='checkbox'?{checked:node.checked}:{value:node.value}}
function editorControls(root){return [...root.querySelectorAll('input,select,textarea')].filter(n=>n.type!=='file'&&!['authorize','watermark','template'].includes(n.id))}
function editorPromptChanged(node){
 const i=Number(node.closest('.seg').dataset.index),s=current.segments[i];
 return node.value!==(s.editable_prompt??s.prompt??'');
}
function editorSnapshot(){
 const fields={};for(const node of editorControls($('editor')))if(node.id&&(!node.matches('select')||node.options.length))fields[node.id]=editorControl(node);
 const rows=selector=>[...document.querySelectorAll(selector)].map(el=>editorControls(el).filter(n=>!n.matches('.segprompt')||editorPromptChanged(n)).map(n=>({key:[...n.classList][0],...editorControl(n)})));
 return {fields,segments:rows('#segments .seg'),tour:rows('#tourPlan .tour-plan-item'),style:$('tourStyleChoices')?.dataset.value,mode};
}
function editorDispatch(node,value){
 if(!node||node.type==='file')return;
 if('checked' in value)node.checked=value.checked;else if(node.tagName!=='SELECT'||[...node.options].some(o=>o.value===value.value))node.value=value.value;
}
function editorRemember(){if(current)editorWrite('talking-current-task-v1',current.id)}
function editorStore(pending=true){
 if(!editorStarted||editorRestoring||!current||editorTask!==current.id||!editorBaseline)return;
 if(editorConflict&&!dirty)return;
 const snapshot=editorSnapshot(),fingerprint=JSON.stringify(snapshot);
 if(pending&&fingerprint===editorLastSnapshot)return;
 if(pending)dirty=true;
 editorLastSnapshot=fingerprint;
 const draft={version:1,task:current.id,baseline:editorBaseline,round:current.round_key||null,snapshot,pending,edited_at:Date.now(),checkpoint:crypto.randomUUID()};
 const local=editorWrite(editorKey(current.id),draft);editorRemember();
 if(pending)editorNote(local?'编辑草稿已保存在本机，正在备份到E盘；生成前仍需点击“保存全部修改”。':'本机草稿缓存不可用，正在尝试备份到E盘，请暂勿关闭页面。');
 clearTimeout(editorServerTimer);editorServerTimer=setTimeout(()=>editorSend(draft),350);
 return draft;
}
function editorSend(draft){
 if(!draft)return editorQueue;
 editorQueue=editorQueue.catch(()=>{}).then(async()=>{
  try{await api('/api/editor-draft',{id:draft.task,draft});if(current?.id===draft.task&&editorRead(editorKey(draft.task))?.checkpoint===draft.checkpoint&&draft.pending)editorNote('编辑草稿已备份到E盘，刷新可恢复；生成前仍需点击“保存全部修改”。')}
  catch(e){if(current?.id===draft.task)editorNote('E盘草稿备份暂未成功：'+e.message+'。本机缓存会保留，请勿清理浏览器数据。')}
 });return editorQueue;
}
function editorChanged(){
 if(editorRestoring||!editorStarted)return;
 clearTimeout(editorTimer);editorTimer=setTimeout(()=>editorStore(true),0);
}
async function editorApply(draft){
 editorRestoring=true;
 try{
  const {snapshot}=draft;
  for(const [id,value] of Object.entries(snapshot.fields))editorDispatch($(id),value);
  if($('tourStyleChoices'))$('tourStyleChoices').dataset.value=snapshot.style||'natural';
  setMode(snapshot.mode==='video'?'video':'text');renderTour(false);
  // The catalog is loaded asynchronously, so restore dependent selects
  // after it has produced the area/wardrobe controls.
  for(let i=0;i<80&&tourSelected()&&tourCatalogLoading;i++)await new Promise(r=>setTimeout(r,50));
  for(const [id,value] of Object.entries(snapshot.fields))editorDispatch($(id),value);
  const restoreRows=(selector,rows)=>[...document.querySelectorAll(selector)].forEach((el,i)=>{
   for(const value of rows[i]||[]){const node=[...el.querySelectorAll('input,select,textarea')].find(n=>n.classList.contains(value.key));editorDispatch(node,value);if(node?.tagName==='SELECT')node.dispatchEvent(new Event('change',{bubbles:true}))}
  });
  restoreRows('#segments .seg',snapshot.segments);restoreRows('#tourPlan .tour-plan-item',snapshot.tour);
  dirty=true;editorLastSnapshot=JSON.stringify(editorSnapshot());renderAppearance();renderStyles();renderTourLook();
  editorNote('已恢复刷新前的编辑草稿（文案、设置与分镜）；生成前请点击“保存全部修改”。');
 }finally{editorRestoring=false}
}
async function restoreConflictingDraft(){
 if(!editorConflict)return;
 const draft=editorConflict;
 if(!confirm('任务的已保存版本已经变化。恢复会替换当前页面的编辑内容，但不会覆盖已保存任务；原草稿历史保留。确定恢复吗？'))return;
 editorStore(true);await editorApply(draft);editorConflict=null;editorBaseline=editorBase(current);editorLastSnapshot='';editorStore(true);
}
async function editorLoad(){
 if(!current)return;
 editorRestoring=true;editorConflict=null;editorTask=current.id;editorRemember();editorBaseline=editorBase(current);
 let draft=editorRead(editorKey(current.id));
 try{const remote=(await api('/api/editor-draft?id='+current.id)).draft;if(remote&&(!draft||remote.edited_at>draft.edited_at))draft=remote}catch{}
 editorRestoring=false;
 if(draft?.pending){
  if(draft.baseline===editorBaseline&&draft.round===(current.round_key||null))await editorApply(draft);
  else {editorConflict=draft;editorNote('发现此前的编辑草稿，但任务已保存版本已变化；已保留两份内容，未自动覆盖。',true)}
 }else editorNote('文案与设置已从E盘载入；修改后会自动备份编辑草稿。');
 editorLastSnapshot=JSON.stringify(editorSnapshot());
}
const editorOriginalRender=render;
render=function(full=true){
 editorOriginalRender(full);
 if(editorStarted&&full&&!editorRestoring&&current?.id===editorTask){
  editorBaseline=editorBase(current);editorRemember();editorLastSnapshot=JSON.stringify(editorSnapshot());
  if(!dirty){editorConflict=null;editorStore(false);editorNote('当前内容已保存；后续修改会自动备份编辑草稿。')}
 }
};
const editorOriginalSelect=selectTask;
selectTask=async function(id){
 if(current?.id===id)return;
 if(uploading){toast('请等待上传完成');return}
 editorStore(true);clearTimeout(editorServerTimer);await editorSend(editorRead(editorKey(current?.id)));
 const prior=current?.id;dirty=false;editorRestoring=true;
 try{await editorOriginalSelect(id)}finally{editorRestoring=false}
 if(current?.id!==prior)await editorLoad();
};
const editorOriginalCreate=create;
create=async function(){
 if(uploading){toast('请等待上传完成');return}
 editorStore(true);clearTimeout(editorServerTimer);await editorSend(editorRead(editorKey(current?.id)));dirty=false;editorRestoring=true;
 try{await editorOriginalCreate()}finally{editorRestoring=false}
 await editorLoad();
};
async function initializeEditor(){
 await refresh();const remembered=editorRead('talking-current-task-v1');const task=state.tasks.find(t=>t.id===remembered)||state.tasks[0];
 if(task){current=await api('/api/task?id='+task.id);render();await editorLoad()}
 editorStarted=true;
 document.addEventListener('input',e=>{if(e.target.closest('#editor'))editorChanged()});
 document.addEventListener('change',e=>{if(e.target.closest('#editor'))editorChanged()});
 document.addEventListener('click',e=>{if(e.target.closest('#editor'))setTimeout(editorChanged,0)});
 window.addEventListener('pagehide',()=>{editorStore(dirty);clearTimeout(editorServerTimer);const draft=current&&editorRead(editorKey(current.id));if(draft)fetch('/api/editor-draft',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':TOKEN},body:JSON.stringify({id:current.id,draft}),keepalive:true}).catch(()=>{})});
}
