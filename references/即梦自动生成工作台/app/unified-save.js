let savingAll=false,unifiedBaseRevision=null;
function unifiedPayload(){
 const body={id:current.id,...form(),base_revision:unifiedBaseRevision||current.editor_revision};
 const rows=[...document.querySelectorAll('#segments .seg')];
 if(rows.length)body.segments=rows.map(el=>({text:el.querySelector('.segtext').value,duration:Number(el.querySelector('.segduration').value)}));
 body.prompt_edits=rows.flatMap((row,i)=>{
  const input=row.querySelector('.segprompt'),segment=current.segments[i];
  const saved=segment.editable_prompt??segment.prompt??'';
  return input.value.trim()!==saved.trim()?[{index:segment.index,text:input.value}]:[];
 });
 if(tourSelected()&&current.production_mode==='tour'){
  if(tourCatalogLoading||!tourCatalog)throw Error('分镜正在加载，请稍候再保存');
  const plan=collectTourPlan();
  if(plan.length!==current.segments.length)throw Error('分镜尚未加载完整，请稍候再保存');
  body.tour_plan=plan;
 }
 return body;
}
async function saveAllContent({allowUploading=false}={}){
 if(!current)throw Error('请先选择口播任务');
 if(savingAll)throw Error('正在保存，请稍候');
 if(uploading&&!allowUploading)throw Error('请等待上传完成');
 let body=unifiedPayload();
 const id=current.id,locked=appearanceLocked();
 if(locked){
  if(!body.prompt_edits.length)throw Error('本轮可保存分段提示词。修改文案或分镜请在当前任务重新制作。');
  const changed=appearanceChanged()||['name','script','speed'].some(key=>body[key]!==current[key])||
   body.duration_source!==(current.duration_source||'auto')||
   body.expected_seconds!==(Number(current.expected_seconds)||null)||
   body.transcribe_model!==(current.transcribe_model||'medium')||
   body.transcribe_keywords!==(current.transcribe_keywords||'')||
   body.segments.some((row,i)=>row.text!==current.segments[i].text||row.duration!==current.segments[i].duration);
  if(changed)throw Error('文案、服装场景或其他设置也有修改。已有视频时，请先核对这些设置，再单独保存分段提示词。');
  body={id,base_revision:body.base_revision,prompt_only:true,prompt_edits:body.prompt_edits};
 }
 savingAll=true;identityVersion++;
 const expanded=[...document.querySelectorAll('#segments .segment-prompt')].map(panel=>panel.open);
 const controls=[...document.querySelectorAll('#editor input,#editor select,#editor textarea,#editor button')].map(n=>[n,n.disabled]);
 for(const [node] of controls)node.disabled=true;
 if($('saveAllStatus'))$('saveAllStatus').textContent='正在保存全部修改……';
 try{
  const saved=await api('/api/save-all',body);
  if(current?.id!==id)throw Error('任务已切换，原任务已保存，请重新打开查看');
  current=saved;dirty=false;render();await refresh();
  document.querySelectorAll('#segments .segment-prompt').forEach((panel,i)=>{panel.open=!!expanded[i]});
  $('saveAllStatus').textContent=locked?'分段提示词已保存。':'文案、分段、服装场景、分镜和提示词已保存。';
  return saved;
 }catch(error){
  if($('saveAllStatus'))$('saveAllStatus').textContent='保存未完成，页面上的修改仍保留：'+error.message;
  throw error;
 }finally{
  savingAll=false;
  for(const [node,disabled] of controls)if(node.isConnected)node.disabled=disabled;
  renderAppearance();renderRunControls();
 }
}
async function saveAll(){await act(async()=>{await saveAllContent();toast('全部修改已保存，分镜不会因重复保存被重置；不生成、不扣积分')})}
saveDraft=saveAll;
saveSegments=saveAll;
saveTourPlan=saveAll;
applyAppearance=saveAll;
const unifiedOriginalRender=render;
render=function(full=true){
 unifiedOriginalRender(full);
 if(full&&!dirty)unifiedBaseRevision=current?.editor_revision;
 if(!$('saveAll'))return;
 $('saveBudgetButton')?.classList.toggle('hidden',!appearanceLocked());
 const active=savingAll||uploading||state.busy||['running','reviewing','assembling','transcribing','calibrating'].includes(current?.status)||
  ['stopping','copying'].includes(current?.restart_request?.status);
 $('saveAll').disabled=active||!current||(appearanceLocked()&&!current.segments.some(s=>!['submitted','submitting','uncertain'].includes(s.status)));
 document.querySelectorAll('#segments .segment-prompt').forEach((panel,i)=>{
  const waiting=['submitted','submitting','uncertain'].includes(current.segments[i]?.status);
  panel.querySelector('.segprompt').readOnly=active||waiting;
  panel.querySelector('.reset-segprompt').disabled=active||waiting;
 });
 if(!savingAll)$('saveAllStatus').textContent=appearanceLocked()?'可以保存分段提示词。修改文案或分镜需在当前任务重新制作。':dirty?'有修改待保存，点击一次即可保存全部内容。':'统一保存文案、分段、服装场景、分镜和提示词。';
};
