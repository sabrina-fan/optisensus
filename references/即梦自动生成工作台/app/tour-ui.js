let tourCatalog=null,tourCatalogLoading=false,tourPlanKey='',tourCatalogContext='';
const tourDefaults={theme:'factory',style:'natural',route:'theme',outfit_policy:'base',product:'auto',product_details:'',camera:'follow',rhythm:'auto',shot_pacing:'adaptive',extras:true,notes:''};
function tourSelected(){return $('production_mode')?.value==='tour'}
function tourForm(){
 if(!$('production_mode'))return {};
 return {production_mode:$('production_mode').value,tour_settings:{theme:$('tour_theme').value,style:tourStyleValue(),route:$('tour_route').value,outfit_policy:$('tour_outfit_policy').value,product:$('tour_product').value,product_details:$('tour_product_details').value,camera:$('tour_camera').value,rhythm:$('tour_rhythm').value,shot_pacing:$('tour_shot_pacing').value,extras:$('tour_extras').checked,notes:$('tour_notes').value}};
}
function tourSettingsChanged(){
 if(!current)return false;
 const chosen=tourForm(),saved={...tourDefaults,...current.tour_settings};
 return chosen.production_mode!==(current.production_mode||'continuous')||Object.keys(chosen.tour_settings).some(k=>chosen.tour_settings[k]!==saved[k]);
}
function tourChange(){dirty=true;renderTour(false);renderAppearance();renderStyles()}
function changeTourTheme(){
 $('tourStyleChoices').dataset.value='natural';
 $('tour_route').value='theme';
 tourChange();
 toast('已限定为所选主题内换区域。点底部“保存全部修改”更新镜头；需要跨地点时再选择跨主题行程。');
}
function tourThemeOptions(value){return Object.entries(tourCatalog.themes).map(([k,v])=>'<option value="'+k+'"'+(k===value?' selected':'')+'>'+esc(v.title)+'</option>').join('')}
function tourPlanControls(s,i){
 const plan=s.tour||{},theme=plan.theme||current.tour_settings.theme,data=tourCatalog.themes[theme],ending=s.ending_plan;
 return '<article class="tour-plan-item" data-index="'+i+'"><div class="tour-plan-head"><strong>第 '+s.index+' 段 · '+s.duration+' 秒</strong><span class="pill">镜头内连贯 · 整句后切镜</span></div>'+
 '<div class="tour-plan-edit-tools"><button type="button" class="mini" onclick="backToTourSequence('+i+')">返回拍摄顺序</button><button type="button" class="mini" onclick="showAllTourEditors()">展开全部分镜</button><span class="note">修改区域、拍摄方式或服装后，点底部“保存全部修改”。</span></div>'+
 '<label>本段地点<select class="tour-plan-theme" aria-label="第'+s.index+'段地点" onchange="changeTourPlanLocation(this,true)">'+tourThemeOptions(theme)+'</select></label>'+
 '<label>起始拍摄区域<select class="tour-plan-area" aria-label="第'+s.index+'段拍摄区域" onchange="changeTourPlanLocation(this,false)">'+data.areas.map(a=>'<option value="'+a.id+'"'+(a.id===plan.area?' selected':'')+'>'+esc(a.title)+'</option>').join('')+'</select></label><p class="note tour-area-description">'+esc(plan.description||'')+'</p>'+
 '<label>本段步行范围<select class="tour-plan-movement" aria-label="第'+s.index+'段活动范围" onchange="changeTourMovement(this)"><option value="stay"'+(plan.movement!=='walk'?' selected':'')+'>留在本区域 · 走路口播</option><option value="walk"'+(plan.movement==='walk'?' selected':'')+'>同一地点 · 走到其他区域</option></select></label><label class="tour-destination-label">走到哪里<select class="tour-plan-end-area" aria-label="第'+s.index+'段走到哪里" onchange="changeTourMovement(this)"></select></label><p class="note tour-route-hint"></p>'+
 '<p class="note tour-sound-hint"></p><label>本段拍摄方式<select class="tour-plan-camera" aria-label="第'+s.index+'段拍摄方式"><option value="follow"'+((plan.camera||current.tour_settings.camera)==='follow'?' selected':'')+'>他人手持拍摄</option><option value="selfie"'+((plan.camera||current.tour_settings.camera)==='selfie'?' selected':'')+'>手持自拍</option></select></label>'+
 '<div class="tour-ending-panel'+(!ending?' hidden':'')+'"><p class="note tour-ending-hint">'+esc(ending?.note||'')+(ending&&!ending.compatible?' 当前结尾区域缺少对应姿态支撑，请换合适区域或调整倒数第二段收尾姿态。':'')+'</p><label class="tour-ending-pose-label'+(ending?.role!=='penultimate'?' hidden':'')+'">倒数第二段收尾姿态<select class="tour-ending-pose" aria-label="第'+s.index+'段收尾姿态" onchange="dirty=true"><option value="auto"'+((plan.ending_pose||'auto')==='auto'?' selected':'')+'>按本段动作与支撑自动安排</option><option value="standing"'+(plan.ending_pose==='standing'?' selected':'')+'>站拍收尾 · 结尾继续站拍</option><option value="seated"'+(plan.ending_pose==='seated'?' selected':'')+'>坐拍收尾 · 结尾继续坐拍</option></select></label></div>'+
 '<label>镜头安排<select class="tour-plan-cut" aria-label="第'+s.index+'段片段连贯方式" onchange="changeTourCut(this)"><option value="continuous"'+((plan.cut_policy||'continuous')==='continuous'?' selected':'')+'>一个连续镜头 · 段内不切镜</option><option value="reframe"'+(plan.cut_policy==='reframe'?' selected':'')+'>两个镜头 · 整句后到另一区域</option><option value="multi_area"'+(plan.cut_policy==='multi_area'?' selected':'')+'>例外 · 三个及以上实际区域，可省略路程</option><option value="long_action"'+(plan.cut_policy==='long_action'?' selected':'')+'>例外 · 省略较长路程</option></select></label><label class="tour-cut-reason-label">省略什么过程<textarea class="tour-cut-reason" rows="2" maxlength="300" aria-label="第'+s.index+'段省略过程" placeholder="例如：省略走到通道另一侧的路程；保留台词">'+esc(plan.cut_reason||'')+'</textarea></label><p class="note tour-cut-hint"></p>'+
 '<label class="tour-shot-end-label">第二镜到哪里<select class="tour-shot-end-area" aria-label="第'+s.index+'段第二镜区域" data-chosen="'+esc(plan.shot_end_area||'')+'" onchange="changeTourShotDestination(this)"></select></label>'+
 '<label>本段服装<select class="tour-plan-outfit" aria-label="第'+s.index+'段服装" onchange="changeTourPlanOutfit(this)"></select></label><textarea class="tour-plan-outfit-custom hidden" aria-label="第'+s.index+'段自定义服装" rows="2" maxlength="1000" placeholder="填写本段服装款式、颜色；换装在场景硬切之间完成">'+esc(plan.outfit_custom||'')+'</textarea>'+
 '<details><summary>逐句语气与表情</summary><p class="note">默认放松、亲和；合适时偶尔短暂微笑，随后自然收回，不全程笑着讲。重点词可短暂认真。需要特别强调的句子，可在本段补充要求中指定。</p>'+(s.performance_plan||[]).map(r=>'<p><strong>'+esc(r.label)+'</strong> · '+esc(r.delivery)+'<br>'+esc(r.text)+'</p>').join('')+'</details><p class="note">从所选区域直接开始，背景随步行自然变化。</p><label>本段补充要求<textarea class="tour-plan-notes" rows="2" aria-label="第'+s.index+'段补充要求">'+esc(plan.notes||'')+'</textarea></label><details><summary>台词与镜头安排（'+(plan.shots?.length||1)+'个镜头）</summary>'+(plan.shots||[]).map(shot=>'<p><strong>'+shot.start+'—'+shot.end+'秒 · '+'人物口播'+'</strong><br>'+esc(shot.description)+'<br><span class="muted">'+esc(shot.text)+'</span></p>').join('')+'</details><details class="tour-motion-preview"><summary>人物与画面发展时间轴（不是切镜点）</summary>'+(s.motion_beats||[]).map(b=>'<p><strong>'+b.start+'—'+b.end+'秒</strong><br>'+esc(b.description)+'</p>').join('')+'</details></article>';
}
function tourPlanArea(el){return tourCatalog.themes[el.querySelector('.tour-plan-theme').value].areas.find(a=>a.id===el.querySelector('.tour-plan-area').value)}
function tourRouteOptions(el){const area=tourPlanArea(el),seconds=current.segments[Number(el.dataset.index)]?.duration||0;return (area.routes||[]).filter(r=>r.min_seconds<=seconds)}
function populateTourCut(el){
 const area=tourPlanArea(el),endSelect=el.querySelector('.tour-shot-end-area'),theme=el.querySelector('.tour-plan-theme').value;
 const chosen=endSelect.value||endSelect.dataset.chosen||'',outfit=el.querySelector('.tour-plan-outfit').value;
 const targets=(area.shot_destinations||[]).map(id=>tourCatalog.themes[theme].areas.find(a=>a.id===id)).filter(a=>a&&a.outfits.includes(outfit));
 const listKey=JSON.stringify(targets.map(a=>a.id));if(endSelect.dataset.key!==listKey){endSelect.innerHTML='<option value="">按区域自动推荐</option>'+targets.map(a=>'<option value="'+a.id+'">'+esc(a.title)+'</option>').join('');endSelect.dataset.key=listKey;endSelect.value=targets.some(a=>a.id===chosen)?chosen:''}
 const policy=el.querySelector('.tour-plan-cut').value,route=tourRouteOptions(el).find(r=>r.id===el.querySelector('.tour-plan-end-area').value),nodes=(route?.path||[]).filter(p=>p!=='@passage');
 const multi=el.querySelector('.tour-plan-movement').value==='walk'&&nodes.length>=3;
 el.querySelector('.tour-plan-cut option[value="multi_area"]').disabled=!multi;
 el.querySelector('.tour-cut-reason-label').classList.toggle('hidden',policy!=='long_action');
 el.querySelector('.tour-shot-end-label').classList.toggle('hidden',policy!=='reframe');
 el.querySelector('.tour-cut-hint').textContent=policy==='continuous'?'本段一个连续镜头，一到两个区域也不切镜；人物自然慢走，走动时镜头随持机者脚步自然起伏。':policy==='reframe'?'本生成片段安排两个完整镜头，整句结束后硬切一次；每个镜头内动作连续，第二镜到所选区域，背景主体和人物实际位置都要变化；不是留在原位换自拍角度。保持人物服装一致。':policy==='multi_area'?(multi?'本路线包含三个及以上实际区域，仅允许一次整句后的硬切省略路程。':'当前路线不足三个实际区域，请改为连续拍摄或修改路线；保存时会检查。'):'请写明要省略的较长路程，仅在完整句子后切一次；其余画面连续，不删减台词。';
}
function changeTourCut(node){populateTourCut(node.closest('.tour-plan-item'));dirty=true;renderTourLook()}
function populateTourMovement(el,end=''){
 const area=tourPlanArea(el),data=tourCatalog.themes[el.querySelector('.tour-plan-theme').value],movement=el.querySelector('.tour-plan-movement'),dest=el.querySelector('.tour-plan-end-area');
 const routes=tourRouteOptions(el),ids=routes.map(r=>r.id);
 movement.querySelector('[value="walk"]').disabled=!ids.length;
 if(!ids.length)movement.value='stay';
 dest.innerHTML=routes.map(r=>'<option value="'+r.id+'">'+esc(data.areas.find(a=>a.id===r.id).title+(r.stairs?' · 短台阶换层':''))+'</option>').join('');if(ids.includes(end))dest.value=end;
 el.querySelector('.tour-destination-label').classList.toggle('hidden',movement.value!=='walk');
 const route=routes.find(r=>r.id===dest.value);
 const target=data.areas.find(a=>a.id===dest.value);
 el.querySelector('.tour-sound-hint').textContent='环境声：'+(area.ambience||'当前地点轻微自然底声')+(movement.value==='walk'&&target?'；到终点后：'+target.ambience:'')+'。正常播放能清楚辨认环境声，低于清晰人声，不加BGM；人物语调随文案自然起伏。';
 populateTourCut(el);
 el.querySelector('.tour-route-hint').textContent=movement.value==='walk'&&route?'候选路线：'+route.titles.join(' → ')+'。按本段时长筛选，实际按场地连接关系；保持服装和物件，不额外增加切镜。':'从本区域直接开场，沿安全通道走路口播。车内和浅水等固定位置原位口播。';
}
function changeTourMovement(node){const el=node.closest('.tour-plan-item'),end=el.querySelector('.tour-plan-end-area').value;if(el.querySelector('.tour-plan-movement').value==='walk'&&el.querySelector('.tour-plan-cut').value==='reframe'){el.querySelector('.tour-plan-cut').value='continuous';el.querySelector('.tour-shot-end-area').value='';el.querySelector('.tour-shot-end-area').dataset.chosen='';}populateTourMovement(el,end);dirty=true;renderTourLook()}
function populateTourOutfit(el,value='base'){
 const area=tourPlanArea(el),select=el.querySelector('.tour-plan-outfit');
 select.innerHTML=area.outfits.map(k=>'<option value="'+k+'">'+esc(tourCatalog.outfits[k])+'</option>').join('');select.value=area.outfits.includes(value)?value:area.outfits[0];
 el.querySelector('.tour-plan-outfit-custom').classList.toggle('hidden',select.value!=='custom');
 if(area.id==='pool_inside')el.querySelector('.tour-plan-camera').value='selfie';
 if(area.id==='pool_edge')el.querySelector('.tour-plan-camera').value='follow';
}
function changeTourPlanLocation(node,themeChanged){
 const el=node.closest('.tour-plan-item'),theme=el.querySelector('.tour-plan-theme').value;
 const shotEnd=el.querySelector('.tour-shot-end-area');shotEnd.value='';shotEnd.dataset.chosen='';delete shotEnd.dataset.key;
 if(themeChanged)el.querySelector('.tour-plan-area').innerHTML=tourCatalog.themes[theme].areas.map(a=>'<option value="'+a.id+'">'+esc(a.title)+'</option>').join('');
 const area=tourPlanArea(el);el.querySelector('.tour-area-description').textContent=area.description;
 el.querySelector('.tour-plan-cut').value='continuous';el.querySelector('.tour-cut-reason').value='';
 el.querySelector('.tour-plan-movement').value='stay';populateTourOutfit(el,el.querySelector('.tour-plan-outfit').value);populateTourMovement(el);
 el.querySelector('.tour-plan-camera').disabled=['pool_inside','pool_edge'].includes(area.id);dirty=true;renderTourLook();
}
function changeTourPlanOutfit(node){const el=node.closest('.tour-plan-item');el.querySelector('.tour-plan-outfit-custom').classList.toggle('hidden',node.value!=='custom');populateTourCut(el);dirty=true;renderTourLook()}
function renderTour(full=false){
 if(!current||!$('production_mode'))return;
 const catalogContext=JSON.stringify([current.id,current.script,current.tour_settings,current.assets?.product_reference]);
 if((!tourCatalog||tourCatalogContext!==catalogContext)&&!tourCatalogLoading){tourCatalogLoading=true;api('/api/tour-catalog?id='+encodeURIComponent(current.id)).then(data=>{if(catalogContext!==JSON.stringify([current?.id,current?.script,current?.tour_settings,current?.assets?.product_reference]))return;tourCatalog=data;tourCatalogContext=catalogContext;tourPlanKey='';const chosen=$('tour_theme').value||current.tour_settings?.theme;$('tour_theme').innerHTML=tourThemeOptions(chosen);renderTour(false)}).catch(e=>toast('场景配置加载失败：'+e.message)).finally(()=>{tourCatalogLoading=false;if(current&&catalogContext!==JSON.stringify([current.id,current.script,current.tour_settings,current.assets?.product_reference]))renderTour(false)})}
 if(full){
  $('production_mode').value=current.production_mode||'continuous';const cfg={...tourDefaults,...current.tour_settings};
  if(!current.segments.length&&current.production_mode!=='tour')cfg.route='auto';
  for(const k of ['theme','route','outfit_policy','product','product_details','camera','rhythm','shot_pacing','notes'])$('tour_'+k).value=cfg[k];
  $('tour_extras').checked=cfg.extras;$('tourStyleChoices').dataset.value=cfg.style;
 }
 moveTourWardrobe();
 const selected=tourSelected(),active=state.busy||uploading||['running','reviewing','transcribing','calibrating','assembling'].includes(current.status),locked=appearanceLocked();
 $('tourOptions').classList.toggle('hidden',!selected);
 $('tourModeDescription').textContent=selected?'场景带看 · 全部Seedance 2.5样片／9:16／480P。自动规划每分钟 3 个镜头，完整句子后硬切，每个镜头内部动作连续。从所选区域直接开场，人物边走边讲；车内和浅水等固定位置原位口播。晴天早晨或温和下午光，暖白自然，自拍与他拍均用标准视角眼高平拍；环境声正常播放可辨。':'连续口播 · 保留原有首段720P、后续480P，人物视频＋首段尾帧＋音色衔接方式。';
 $('production_mode').disabled=active;
 for(const node of $('tourOptions').querySelectorAll('input,select,textarea'))node.disabled=active;
 $('tourLockInfo').textContent=locked?'本轮已有视频。修改设置后点“在当前任务重新制作”，上一轮保存到历史。':'文案、分段、服装场景和分镜可一起修改，点底部“保存全部修改”一次保存。按时长安排时，每个生成片段可含两个镜头，完整句子后切镜；连贯性指每个镜头内部动作连续，切后构图独立。关键词推荐不代替确认。';
 const areas=tourCatalog?.themes?.[$('tour_theme').value]?.areas||[];$('tourAreaSummary').textContent='可用区域：'+areas.map(a=>a.title).join(' · ')+'。未写明拍摄地点时，在所选主题内轮换。实际顺序见下方分镜。';
 for(const role of ['product_reference','location_reference']){
  const slot=$('tourPreview_'+role),name=current.assets[role],meta=current.asset_metadata?.[role];const key=JSON.stringify([current.id,name,meta]);if(slot.dataset.key===key)continue;slot.dataset.key=key;
  slot.innerHTML=name?'<strong>'+esc(meta?.original_name||name)+'</strong><br>'+(/\.(png|jpe?g|webp)$/i.test(name)?'<img alt="'+(role==='product_reference'?'产品':'场地')+'参考预览" src="'+media(name)+'">':'<video controls preload="metadata" src="'+media(name)+'"></video>')+'<button type="button" class="mini" onclick="removeTourReference(\''+role+'\')">移除此参考</button>':'<span class="muted">选填；没有素材时按文案与产品说明生成</span>';
 }
 const mismatch=$('tour_theme').value!==current.tour_settings?.theme;
 $('tourPlanSection').classList.toggle('hidden',!selected||!current.segments.length||current.production_mode!=='tour'||mismatch);
 if(selected&&current.production_mode==='tour'&&tourCatalog){
  const key=JSON.stringify([current.id,current.round_key,current.tour_settings,current.segments.map(s=>[s.index,s.duration,s.text,s.tour])]);
  if(key!==tourPlanKey){tourPlanKey=key;$('tourPlan').innerHTML=current.segments.map(tourPlanControls).join('');for(const el of $('tourPlan').querySelectorAll('.tour-plan-item')){const plan=current.segments[Number(el.dataset.index)].tour||{};populateTourOutfit(el,plan.outfit_mode||'base');populateTourMovement(el,plan.end_area||'');}}
 }
 renderTourLook();$('saveTourPlan').disabled=active||locked;
 if($('optimizeTourPending'))$('optimizeTourPending').disabled=active||!current.segments.some(s=>!s.file&&!s.cost&&!s.submitted_at&&!s.record_key&&!['submitted','submitting','uncertain'].includes(s.status));
 for(const node of $('tourPlan').querySelectorAll('input,select,textarea,button'))node.disabled=active||locked;
 for(const node of $('tourPlan').querySelectorAll('.tour-plan-theme'))node.disabled=active||locked||($('tour_route').value!=='auto'&&node.value===$('tour_theme').value);
 for(const el of $('tourPlan').querySelectorAll('.tour-plan-item'))if(['pool_inside','pool_edge'].includes(tourPlanArea(el)?.id))el.querySelector('.tour-plan-camera').disabled=true;
 for(const el of $('tourPlan').querySelectorAll('.tour-plan-item'))if(!tourRouteOptions(el).length)el.querySelector('.tour-plan-movement option[value="walk"]').disabled=true;
 if($('tourCameraHint'))$('tourCameraHint').textContent=$('tour_camera').value==='selfie'?'前置单手自拍，眼高平拍，随自己的脚步上下起伏、轻微左右晃动，停步后自然收小。':'他拍眼高平拍，人物居中，发顶留白约22%，画面拍到膝盖附近。镜头随摄影者的脚步轻微起伏，人物停下后摄影者轻移换位，保留手持微动。';
 if($('tourShotSummary')){const info=current.shot_summary; $('tourShotSummary').textContent=info?'全片约'+info.duration+'秒 · '+info.planned+'个镜头 · '+info.generation_segments+'个生成片段。'+info.note+(info.warning?' '+info.warning:''):'保存文案后显示实际镜头数和生成片段数。自动规划按每分钟 3 个镜头。';}
 for(const id of ['continuousCamera','continuousScenePicker','continuousSceneText','continuousPolicy'])$(id)?.classList.toggle('hidden',selected);$('tourOutputPolicy').classList.toggle('hidden',!selected);
 for(const [id,text] of [['profileSummary','Seedance 2.5 样片模式 · 9:16<br>所有段：480P<br>同一人物视频＋音色；可选产品／场地参考'],['preflightHelp','逐段引用人物、音色及已选素材。沿用首段服装时，后续段会尝试从首段提取衣服局部图，一起引用并重新核价。检查过程不扣积分。'],['generationHelp','场景带看使用全能参考、9:16、480P Seedance 2.5样片；各段引用人物视频＋音色和选填参考，默认段内连贯、段间硬切；段内例外需确认，不截首段尾帧。生成前读取报价并检查预算。'],['outputSummary','<h3>场景带看输出</h3><div class="note">✓ 同一人物与音色，亲和微笑<br>✓ 地点、拍摄方式、服装逐段可改<br>✓ 原服装为主，可选偶尔换装<br>✓ 段内连续拍摄，段间完整收尾硬切<br>✓ 眼高平拍，人物走路口播<br>✓ 自然环境与合理使用痕迹<br>✓ 无字幕、小字、BGM或画中画<br>✓ 全部480P样片，最多30秒一次生成<br>✓ 成片按日期保存到E盘</div>']]){const node=$(id);if(!node)continue;if(!node.dataset.continuous)node.dataset.continuous=node.innerHTML;node.innerHTML=selected?text:node.dataset.continuous;}
}
async function saveTourPlan(){return saveAll()}
async function removeTourReference(role){await act(async()=>{if(dirty)throw Error('请先保存当前修改，再移除参考');current=await api('/api/tour-reference/remove',{id:current.id,role});render();toast('已取消本轮引用，原文件仍保留在E盘')})}
async function optimizeTourPending(){await act(async()=>{if(dirty)throw Error('请先保存当前修改');current=await api('/api/tour-optimize-pending',{id:current.id});render();toast('未生成镜头已优化；已提交片段保留，没有提交生成、不扣积分')})}

function changeTourShotDestination(){dirty=true;renderTourLook()}

function collectTourPlan(){
 return [...$('tourPlan').querySelectorAll('.tour-plan-item')].map(el=>({theme:el.querySelector('.tour-plan-theme').value,area:el.querySelector('.tour-plan-area').value,ending_pose:el.querySelector('.tour-ending-pose').value,cut_policy:el.querySelector('.tour-plan-cut').value,shot_end_area:el.querySelector('.tour-shot-end-area').value,cut_reason:el.querySelector('.tour-cut-reason').value,movement:el.querySelector('.tour-plan-movement').value,end_area:el.querySelector('.tour-plan-end-area').value,camera:el.querySelector('.tour-plan-camera').value,outfit_mode:el.querySelector('.tour-plan-outfit').value,outfit_custom:el.querySelector('.tour-plan-outfit-custom').value,notes:el.querySelector('.tour-plan-notes').value}));
}

function showAllTourEditors(){
 for(const el of $('tourPlan').querySelectorAll('.tour-plan-item'))el.classList.remove('tour-edit-target');
}
function openTourShotEditor(index,shot=null){
 const el=$('tourPlan').querySelector('.tour-plan-item[data-index="'+index+'"]');
 if(!el||$('tourPlanSection').classList.contains('hidden')){
  toast('整体主题或行程已更改，请先点底部“保存全部修改”更新方案，再修改镜头。');return;
 }
 showAllTourEditors();el.classList.add('tour-edit-target');
 for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
 const second=shot===1,policy=el.querySelector('.tour-plan-cut').value;
 const field=el.querySelector(second?(policy==='reframe'?'.tour-shot-end-area':'.tour-plan-movement'):'.tour-plan-area');
 const target=field&&!field.closest('.hidden')?field:el.querySelector('.tour-plan-cut');
 if(!target.disabled)target.focus({preventScroll:true});
 const top=(shot===null?el:target).getBoundingClientRect().top+window.scrollY-(shot===null?18:100);
 window.scrollTo({top:Math.max(0,top),behavior:'instant'});
 if(appearanceLocked())toast('本轮已有生成记录。要修改后重新生成，请先在当前任务重新制作，原视频和记录保留。');
 else if(state.busy||uploading)toast('任务执行或上传期间暂不能修改，请等待完成。');
}
function backToTourSequence(index){
 showAllTourEditors();
 const button=$('tourSequence').querySelector('.tour-sequence-edit[data-index="'+index+'"]');
 if(button){button.scrollIntoView({block:'center',inline:'nearest'});button.focus({preventScroll:true})}
 else $('tourSequenceSection').scrollIntoView({block:'start'});
}
