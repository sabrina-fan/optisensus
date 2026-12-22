function syncWardrobeCatalogLabels(){
 const clothes=state.styles?.wardrobe;if(!clothes)return;
 const filter=$('wardrobeFilter');
 if(filter)for(const option of filter.options){const category=option.value;option.textContent=category==='all'?'全部服装 · '+clothes.length+'套':category+' · '+clothes.filter(s=>s.category===category).length+'套'}
 const summary=$('tourWardrobeSummary');if(summary)summary.textContent='打开服装款式库 · '+clothes.length+'套可选';
}
function tourStyleValue(){return $('tourStyleChoices')?.dataset.value||'natural'}
function tourSceneImage(theme,style,area){return '/assets/styles/tour-'+theme+'-'+style+'-'+area+'.svg'}
function tourSequencePending(segment,plan){
 if(!plan)return false;
 const defaults={ending_pose:'auto',cut_policy:'continuous',movement:'stay',camera:current.tour_settings.camera,outfit_mode:'base'};
 return Object.keys(plan).some(key=>{
  if(key==='end_area'&&plan.movement!=='walk'&&segment.tour?.movement!=='walk')return false;
  if(key==='shot_end_area'&&plan.cut_policy!=='reframe'&&segment.tour?.cut_policy!=='reframe')return false;
  if(key==='outfit_custom'&&plan.outfit_mode!=='custom'&&segment.tour?.outfit_mode!=='custom')return false;
  return (plan[key]??defaults[key]??'')!==(segment.tour?.[key]??defaults[key]??'');
 });
}
function tourSequenceShotPreview(segment,plan){
 const pending=tourSequencePending(segment,plan),count=plan?.cut_policy==='continuous'?1:2;
 if(pending)return '<p class="note tour-sequence-pending">本段有修改待保存；保存后更新逐镜时长与构图。</p>'+Array.from({length:count},(_,j)=>'<p class="tour-shot-preview"><button type="button" class="mini tour-shot-edit" onclick="openTourShotEditor('+(segment.index-1)+','+j+')">修改镜头'+(j+1)+'</button></p>').join('');
 return (segment.tour?.shots||[]).map((shot,j)=>'<p class="tour-shot-preview"><strong>镜头'+(j+1)+' · '+shot.start+'—'+shot.end+'秒</strong><br>'+esc(shot.description.split('；构图：').pop().slice(0,110))+'<button type="button" class="mini tour-shot-edit" onclick="openTourShotEditor('+(segment.index-1)+','+j+')">修改镜头'+(j+1)+'</button></p>').join('');
}
function moveTourWardrobe(){
 const target=tourSelected()?$('tourWardrobeMount'):$('continuousWardrobeMount');
 if(target&&$('wardrobePicker').parentElement!==target)target.appendChild($('wardrobePicker'));
 if($('appearanceIntro'))$('appearanceIntro').textContent=tourSelected()?'服装款式库与整组场景方案已放在上方“视频生成方式”内，可查看全部区域和拍摄顺序。这里可补充服装文字或使用自己的选款照片。':`${state.styles?.wardrobe?.length||0}套服装、${state.styles?.scene?.length||0}种场景，可搭配固定机位或手持自拍。预览为款式与布局示意，实际人物画面由即梦生成。`;
}
function selectTourStyle(id){
 const styles=tourCatalog?.themes?.[$('tour_theme').value]?.styles||[];
 if(!styles.some(s=>s.id===id))return;
 $('tourStyleChoices').dataset.value=id;dirty=true;renderTourLook();renderAppearance();
}
function renderTourLook(){
 if(!current||!$('tourLookPanel')||!tourSelected()||!tourCatalog||!state.styles)return;
 const theme=$('tour_theme').value,data=tourCatalog.themes[theme],style=tourStyleValue();if(!data)return;
 const chosen=data.styles.find(s=>s.id===style)||data.styles[0];
 const disabled=state.busy||uploading||['running','reviewing','transcribing','calibrating','assembling'].includes(current.status);
 const choices=$('tourStyleChoices'),key=JSON.stringify([theme,chosen.id,disabled]);
 if(choices.dataset.renderKey!==key){choices.dataset.renderKey=key;choices.innerHTML=data.styles.map(s=>'<button class="tour-style-choice" type="button" aria-label="选择整组场景'+esc(s.title)+'" aria-pressed="'+(s.id===chosen.id)+'" '+(disabled?'disabled':'')+' onclick="selectTourStyle(\''+s.id+'\')"><div class="tour-style-mosaic">'+data.areas.slice(0,4).map(a=>'<img src="'+tourSceneImage(theme,s.id,a.id)+'" alt="'+esc(s.title+' '+a.title+'布局示意')+'">').join('')+'</div><strong>'+(s.id===chosen.id?'✓ ':'')+esc(s.title)+'</strong><small>同一地点 · '+data.areas.length+'个区域 · 整组使用</small></button>').join('')}
 $('tourStyleDescription').textContent=chosen.description+'。有场地参考时优先按实际参考，示意图只表示布局与色调。';
 const outfit=$('wardrobe').value||current.wardrobe,match=state.styles.wardrobe.find(s=>s.description===outfit||s.legacy_descriptions?.includes(outfit));
 const outfitKey=JSON.stringify([outfit,match?.id]);
 if($('tourOutfitSummary').dataset.key!==outfitKey){$('tourOutfitSummary').dataset.key=outfitKey;$('tourOutfitSummary').innerHTML=(match?'<img src="'+match.image+'" alt="'+esc(match.title)+'服装示意">':'<div class="custom-outfit">自定义服装</div>')+'<div><strong>基础服装：'+esc(match?.title||'自定义款式')+'</strong><p class="note">'+esc(outfit)+'</p><p class="note">默认各段沿用此款；临时换装只按下方已确认分镜执行，回到原服装段时恢复此款。</p><button type="button" class="mini" onclick="openTourWardrobe()">选择服装款式</button></div>'}
 const saved=current.production_mode==='tour'&&!dirty&&(current.tour_settings?.theme||'factory')===theme&&(current.tour_settings?.style||'natural')===chosen.id&&outfit===current.wardrobe;
 $('tourLookStatus').textContent=saved?'当前整组服装与场景已保存，生成时按这一组风格执行。':'当前为待保存预览。选好后点底部“保存全部修改”；已有视频请在当前任务重新制作。';
 $('tourLookStatus').classList.toggle('danger',!saved);
 const galleryKey=JSON.stringify([theme,chosen.id]);
 if($('tourRegionGallery').dataset.key!==galleryKey){$('tourRegionGallery').dataset.key=galleryKey;$('tourRegionGallery').innerHTML=data.areas.map(a=>'<article class="tour-region"><img src="'+tourSceneImage(theme,chosen.id,a.id)+'" alt="'+esc(a.title)+'布局示意"><strong>'+esc(a.title)+'</strong><p>'+esc(a.description)+'</p></article>').join('')}
 const sameTheme=current.production_mode==='tour'&&current.tour_settings?.theme===theme;
 const els=[...$('tourPlan').querySelectorAll('.tour-plan-item')];
 const rows=sameTheme?current.segments.map((s,i)=>{const el=els[i],t=el?.querySelector('.tour-plan-theme')?.value||s.tour?.theme||theme,id=el?.querySelector('.tour-plan-area')?.value||s.tour?.area;return {segment:s,theme:t,shotEnd:(el?el.querySelector('.tour-plan-cut')?.value:s.tour?.cut_policy)==='reframe'?(el?el.querySelector('.tour-shot-end-area')?.value:s.tour?.shot_end_area):'',area:tourCatalog.themes[t]?.areas.find(a=>a.id===id),outfit:el?.querySelector('.tour-plan-outfit')?.value||s.tour?.outfit_mode||'base',action:s.tour?.action,camera:el?.querySelector('.tour-plan-camera')?.value||s.tour?.camera||current.tour_settings.camera,movement:el?.querySelector('.tour-plan-movement')?.value||s.tour?.movement||'stay',end:tourCatalog.themes[t]?.areas.find(a=>a.id===(el?.querySelector('.tour-plan-end-area')?.value||s.tour?.end_area))}}).filter(r=>r.area):[];
 const pendingPlans=collectTourPlan();
 const seqKey=JSON.stringify([theme,chosen.id,rows,pendingPlans]);
 if($('tourSequence').dataset.key!==seqKey){$('tourSequence').dataset.key=seqKey;$('tourSequence').innerHTML=rows.map(({segment:s,theme:t,area:a,outfit:o,action,camera,movement,end,shotEnd},i)=>'<article><button type="button" class="primary tour-sequence-edit" data-index="'+(s.index-1)+'" onclick="openTourShotEditor('+(s.index-1)+')">修改本段镜头</button><img src="'+tourSceneImage(t,chosen.id,a.id)+'" alt="第'+s.index+'段 '+esc(a.title)+'布局示意"><p><strong>第'+s.index+'段 · '+s.duration+'秒</strong><br>'+(s.file||['submitted','submitting','uncertain'].includes(s.status)?'<span class="note">已提交原方案 · 新规则不会改写原视频</span><br>':'<span class="note">待生成方案 · 逐镜眼高平拍</span><br>')+esc(tourCatalog.themes[t].title+' · '+a.title+(movement==='walk'&&end?' → '+end.title:''))+(i<rows.length-1?' → 完整收尾硬切':' · 完整结束')+(movement==='walk'&&end?'<br><img src="'+tourSceneImage(t,chosen.id,end.id)+'" alt="终点 '+esc(end.title)+'布局示意">':'')+(shotEnd?'<br>第二镜 → '+esc(tourCatalog.themes[t].areas.find(a=>a.id===shotEnd)?.title||shotEnd)+'<br><img src="'+tourSceneImage(t,chosen.id,shotEnd)+'" alt="第二镜区域示意">':'')+'<br>本段'+(pendingPlans[s.index-1]?.cut_policy==='continuous'?1:2)+'个镜头 · 每镜动作连贯<br>服装：'+esc(tourCatalog.outfits[o]||'原服装')+'<br>拍摄：'+(camera==='selfie'?'手持自拍':'他人手持')+'</p><p title="'+esc(action)+'">'+esc((action||'').slice(0,50))+((action||'').length>50?'…':'')+'</p><div class="tour-sequence-shots">'+tourSequenceShotPreview(s,pendingPlans[s.index-1])+'</div></article>').join('')}
 $('tourSequenceNote').textContent=rows.length?'点击卡片上的“修改本段镜头”进入对应设置，修改后点底部“保存全部修改”。按逐段分镜排列；生成片段数与镜头数分别规划，每段可含两个完整镜头，整句后推进到另一区域，全片交替安排拿放、扶靠、手势与自然交流，不强制每镜碰物，开头先交代地点与风格；慢走路线展示起点和终点，可重复同一区域。预览只展示构图与风格，实际产品按文案、产品类别及参考素材生成。':(current.segments.length&&current.tour_settings?.theme!==theme?'场景主题已切换，点底部“保存全部修改”后按新主题更新拍摄顺序；旧主题的分镜不会带入新方案。':'保存文案并分段后，在这里查看这条视频的实际区域顺序与时长。');
 if(sameTheme)els.forEach(el=>{const t=el.querySelector('.tour-plan-theme').value,area=tourCatalog.themes[t].areas.find(a=>a.id===el.querySelector('.tour-plan-area').value);if(!area)return;let img=el.querySelector('.tour-area-picture');if(!img){img=document.createElement('img');img.className='tour-area-picture';el.prepend(img)}img.src=tourSceneImage(t,chosen.id,area.id);img.alt=area.title+'布局示意';el.querySelector('.tour-area-description').textContent=area.description;});
}
function openTourWardrobe(){const details=document.querySelector('.tour-wardrobe-library');details.open=true;details.scrollIntoView({behavior:'smooth',block:'start'})}
function randomizeTourLook(){
 const clothes=filteredStyles('wardrobe'),all=clothes.length?clothes:state.styles.wardrobe,options=all.filter(s=>s.description!==$('wardrobe').value),pick=(options.length?options:all)[Math.floor(Math.random()*(options.length||all.length))];
 if(pick)selectStyle('wardrobe',pick.id);
 const styles=tourCatalog?.themes?.[$('tour_theme').value]?.styles||[],next=styles.filter(s=>s.id!==tourStyleValue());
 if(next.length)selectTourStyle(next[Math.floor(Math.random()*next.length)].id);
 toast('已搭配本主题的一套服装和整组场景，保存后生效。');
}
document.addEventListener('change',event=>{if(event.target.closest('#tourPlan')){dirty=true;renderTourLook()}});
document.addEventListener('input',event=>{if(event.target.id==='wardrobe'||event.target.matches('.tour-plan-outfit-custom'))renderTourLook()});
