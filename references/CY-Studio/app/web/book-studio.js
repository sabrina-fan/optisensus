'use strict';
(() => {
  const shelf=$('book-shelf'), desk=$('book-desk'), form=$('book-form');
  const copy=$('book-copy'), listen=$('book-listen'), effort=$('book-effort');
  const bookCards=new Map(), draftsByBook=new Map();
  let library=[], current=null, draft=null, audioURL='', mounted=false, request=0, online=true;
  const notice=(text='',ok=false)=>message('book-notice',text,ok);
  const visible=()=>!$('book-studio-page').hidden;
  const jobsFor=id=>state.jobs.filter(j=>j.bookId===id && !j.taskClosedAt && !['discarded','draft'].includes(j.status));
  const freeSupported=()=>state.bookStyleVersion>=2;
  const freeReady=()=>freeSupported() && directorReady() && !!state.provider.model && !!state.provider.revision;
  const isFree=()=>direct() && draft.bookStyle.mode==='free';
  const blank=()=>({audio:null,copy:'',fileName:'',style:null,bookStyle:{mode:freeReady() && state.provider.protocol==='responses'?'free':'smart',ids:[],sourceJob:'',brief:''},ref:null,effort:null,busy:false,batch:newBatch(),batchEnroll:false,mode:'auto',soundProfile:'natural',soundOnline:true,useModel:false,insert:null,at:'',label:''});
  const soundHints={natural:'翻书、划线等动作配上对应的声音。',soft:'降低动作音效的音量，让口播更突出。',off:'保留口播和配乐，关掉动作音效。'};
  const soundButtons=$('book-sound').querySelectorAll('button');
  function showSound(){
    for(const button of soundButtons)button.setAttribute('aria-pressed',String(button.value===draft.soundProfile));
    const enabled=state.bookSoundSearch===true,search=enabled&&draft.soundProfile!=='off';
    $('book-sound').querySelector('[value=natural]').textContent=enabled?'自动匹配':'自然';
    $('book-sound-search').hidden=!search;
    $('book-sound-online').checked=draft.soundOnline;
    $('book-sound-info').textContent=search?
      '按文案和画面动作匹配音效。'+(draft.soundProfile==='soft'?'音量更轻。':'')+
      (draft.soundOnline?'只发送动作关键词，断网时使用本地库。':'仅检索本地音效库。'):
      soundHints[draft.soundProfile];
  }
  $('book-sound-online').onchange=e=>{draft.soundOnline=e.target.checked;showSound();};
  for(const button of soundButtons)button.onclick=()=>{draft.soundProfile=button.value;showSound();};
  const effortKeys=['low','medium','high','xhigh'];
  const freeEffort=new Option('推理 · 最高','max');
  effort.append(...effortKeys.map(id=>new Option('推理 · '+(id==='xhigh'?'极高':effortLabels[id]),id)));
  effort.onchange=()=>{draft.effort=effort.value;};
  $('book-provider').onclick=()=>$('settings').click();
  const hasBatch=()=>!!(state.bookDirect && state.bookBatch?.maxItems);
  const batching=()=>hasBatch() && draft?.mode==='batch';
  const direct=()=>!!state.bookDirect && (draft?.mode==='auto' || batching());
  let pictureURL='';
  function releasePicture(){
    if(pictureURL)URL.revokeObjectURL(pictureURL);
    pictureURL='';$('book-insert-thumb').removeAttribute('src');
  }
  function drawPicture(){
    releasePicture();
    const file=draft.insert;
    $('book-insert-edit').hidden=!file;
    $('book-insert-info').textContent=file?file.name:'没有截图也能出片，系统会按配音选实拍和书页。';
    $('book-insert-at').value=draft.at;$('book-insert-label').value=draft.label;
    if(file){pictureURL=URL.createObjectURL(file);$('book-insert-thumb').src=pictureURL;}
  }
  function setMode(mode){
    if(!draft || draft.busy || (mode==='batch' && !hasBatch()))return;
    listen.pause();draft.mode=mode;notice();drawBatch();update();
  }
  $('book-direct').onclick=()=>setMode('auto');
  $('book-batch-mode').onclick=()=>setMode('batch');
  $('book-steps').onclick=()=>setMode('guided');
  $('book-use-model').onchange=e=>{draft.useModel=e.target.checked;update();};
  $('book-insert-at').oninput=e=>{draft.at=e.target.value;};
  $('book-insert-label').oninput=e=>{draft.label=e.target.value;};
  $('book-insert-clear').onclick=()=>{draft.insert=null;draft.at=draft.label='';drawPicture();notice();};
  const lookDialog=$('book-look-dialog'),lookView=$('book-look-view'),modeBox=$('book-direction');
  const brief=$('book-free-brief');
  brief.oninput=()=>{draft.bookStyle.brief=brief.value;};
  $('book-free-settings').onclick=()=>$('settings').click();
  const lookModes={free:'Codex 自由创作',smart:'智能匹配',random:'全库随机',pick:'指定风格',follow:'爆款延续'};
  let lookData=null,lookBook='',lookKey='',lookLoad=null,lookSeq=0,lookEdit=null,lookError='';
  const lookStyle=(id)=>lookData?.styles.find(x=>x.id===id);
  const looksKey=()=>current.id+':'+state.bookStyleVersion+':'+state.jobs.filter(j=>j.bookId===current.id&&j.final).map(j=>j.id+j.final+(j.historyDeleted?.[j.final]||'')).join(',');
  const validLook=()=>{const p=draft.bookStyle;return p.mode==='free'?freeReady():p.mode==='pick'?p.ids.length>0&&p.ids.every(id=>lookStyle(id)):p.mode==='follow'?!!lookData?.sources.some(s=>s.id===p.sourceJob):true;};
  async function loadLooks(force=false){
    if(!current || !state.bookStyleVersion)return;
    const key=looksKey();if(!force && key===lookKey)return lookLoad;
    const book=current,seq=++lookSeq;lookKey=key;lookError='';
    if(lookBook!==book.id){lookBook=book.id;lookData=null;}
    lookLoad=api('/api/book-styles?bookId='+encodeURIComponent(book.id)).then(data=>{
      if(lookBook===book.id&&seq===lookSeq)lookData=data;
    }).catch(err=>{if(seq===lookSeq)lookError='无法读取风格库，请点击重试。';}).finally(()=>{if(seq===lookSeq){lookLoad=null;update();}});
    return lookLoad;
  }
  function showLooks(auto,batch){
    modeBox.hidden=!auto || !state.bookStyleVersion;if(modeBox.hidden)return;
    const free=isFree();
    if(!free && looksKey()!==lookKey)loadLooks();
    const pref=draft.bookStyle,pick=pref.mode==='pick',follow=pref.mode==='follow',help=$('book-look-help'),choose=$('book-look-choose');
    for(const b of modeBox.querySelectorAll('.book-modes button'))b.setAttribute('aria-pressed',String(b.value===pref.mode));
    $('book-free').hidden=!freeSupported() && !free;
    $('book-free-notes').hidden=!free;
    $('book-free-settings').hidden=!free || !freeSupported() || !state.deepCodex || freeReady();
    choose.hidden=free || !(pick||follow||lookError);choose.textContent=lookError?'重试':follow?'选择历史成片':pref.ids.length?'更换风格':'选择风格';
    const total=lookData?lookData.layoutCount+' 套竖屏版式 · '+lookData.styles.length+' 个风格选项':'正在读取风格库…';
    const src=lookData?.sources.find(s=>s.id===pref.sourceJob);
    help.textContent=free?(!freeSupported()?'当前后台不支持自由创作，请更新后台或手动切换风格。':!state.deepCodex?'未找到本机 Codex。可选其他风格出片。':!freeReady()?'请先在供应商设置里连接模型，再开始自由创作。':state.bookStyleVersion>=3?'按口播组合风格库排版，开场花字、实拍、图解和书页随内容切换。同批优先错开组合与配乐。':'当前使用旧版自由创作。'):lookError || (pick?(pref.ids.length?'已选 '+pref.ids.length+' 个。'+(batch?'按选择顺序轮换。':'从所选风格中匹配。'):'可选 1–30 个风格，批量按选择顺序轮换。'):follow?(src?'延续「'+src.design+'」及切镜节奏，重新匹配素材和配乐。':'选本书的一条历史成片，沿用版式和切镜节奏。'):
      (pref.mode==='smart'?'按口播内容和语速搭配。':'从全部风格中随机选取。')+total+(batch?'，优先错开同批版式和配乐。':''));
    if(free && freeReady() && state.provider.protocol!=='responses')help.textContent+='　此模式使用 Responses 接口，请先在供应商设置中测试 Codex。';
    if(state.bookStyleVersion<3 && (state.bookStyleVersion===1 || free))help.textContent+='　当前后台还没加载混合排版。保存工作并重启电脑后，再打开 Studio。';
    const chips=$('book-look-chips'),ids=pick?pref.ids:follow&&src?[src.id]:[],sig=[current.id,pref.mode,lookData?.styles.length||0,...ids].join(':');
    chips.hidden=!ids.length;
    if(chips.dataset.sig!==sig){chips.dataset.sig=sig;chips.replaceChildren();ids.forEach((id,i)=>{
      const text=pick?(i+1)+' · '+(lookStyle(id)?.name||id):src.title;
      const b=el('button',text+'  ×');b.type='button';b.title='移除 '+text;b.onclick=()=>{if(draft.busy)return;if(pick)draft.bookStyle.ids=draft.bookStyle.ids.filter(s=>s!==id);else draft.bookStyle.sourceJob='';update();};chips.append(b);
    });}
    if(!validLook()||(!free&&lookError))$('book-create').disabled=true;
  }
  function showReports(jobs){
    for(const job of jobs){
      const rep=job.directReport,card=bookCards.get(job.id)?.node;if(!card||!rep?.styleName)continue;
      const header=card.querySelector('.job-id');if(!header)continue;
      const prev=header.querySelector('.bl-report');if(prev?.dataset.version===job.final && prev)continue;
      const details=el('details','','bl-report');details.dataset.version=job.final||'';
      details.append(el('summary',[(lookModes[rep.styleMode]||'画面风格')+' · '+rep.styleName,rep.design!==rep.styleName?rep.design:'',rep.music].filter(Boolean).join(' / ')),el('p',rep.styleReason||''));
      if(rep.artMix?.layouts?.length){
        details.append(el('p','本片排版 · '+rep.artMix.layouts.join(' × ')));
        if(rep.artMix.roles?.length)details.append(el('p','镜头设计 · '+rep.artMix.roles.join(' / ')));
      }
      if(rep.motionNames?.length)details.append(el('p',(rep.styleMode==='free'?'动效 ':'图鉴动效 ')+rep.motionCount+' 处 · '+rep.motionNames.join('、')));
      if(prev)prev.replaceWith(details);else header.append(details);
    }
  }
  function lookPreview(item){
    const video=lookView.querySelector('video');$('book-look-viewtitle').textContent=item.title||item.name;
    video.src=item.preview||('/media/'+encodeURIComponent(item.id)+'/'+encodeURIComponent(item.final));
    lookView.showModal();video.play().catch(()=>{});
  }
  $('book-look-viewclose').onclick=()=>lookView.close();
  lookView.onclose=()=>{const v=lookView.querySelector('video');v.pause();v.removeAttribute('src');v.load();};
  function markSelection(){
    const {ids,follow}=lookEdit;
    for(const b of $('book-look-grid').querySelectorAll('.bl-item')){
      const at=ids.indexOf(b.dataset.id);b.setAttribute('aria-pressed',String(at!==-1));b.firstChild.dataset.order=follow?'✓':String(at+1);
    }
    $('book-look-selected').textContent=follow?(ids.length?'已选择 1 条成片':'选择 1 条历史成片'):'已选择 '+ids.length+' / 30 个风格';
    $('book-look-apply').disabled=!ids.length;$('book-look-clear').disabled=!ids.length;
  }
  function showLookGrid(){
    const {follow}=lookEdit,query=$('book-look-query').value.trim().toLowerCase(),group=$('book-look-group').value,layout=$('book-look-layout').value;
    const list=(follow?lookData.sources:lookData.styles).filter(x=>(follow||((!group||x.library===group)&&(!layout||x.layout===layout))) && [x.id,x.title,x.name,x.styleName,x.family,x.layoutName,x.design].join(' ').toLowerCase().includes(query));
    const grid=$('book-look-grid');grid.replaceChildren();grid.scrollTop=0;
    $('book-look-count').textContent=list.length+(follow?' 条成片':' 个风格');
    if(!list.length)grid.append(el('div',follow&&!lookData.sources.length?'本书还没有可延续的自动剪辑成片。先用智能匹配制作一条。':'没有匹配的结果，试试其他关键词。','bl-empty'));
    for(const x of list){
      const card=el('div','','bl-tile'),b=el('button','','bl-item'),pic=el('div',follow?x.design:x.layoutName,'bl-thumb');b.type='button';b.dataset.id=x.id;
      if(x.poster){const im=el('img');im.loading='lazy';im.decoding='async';im.alt='';im.onerror=()=>im.remove();im.src=x.poster;pic.append(im);}
      const sub=follow?[x.styleName,Math.round(x.seconds)+' 秒',new Date(x.created*1000).toLocaleDateString('zh-CN')].join(' · '):lookData.groups[x.library]+' · '+x.layoutName;
      b.append(pic,el('strong',x.title||x.name),el('small',sub));b.title=x.title||x.name;
      b.onclick=()=>{const list=lookEdit.ids,at=list.indexOf(x.id);if(at>=0)list.splice(at,1);else if(follow)lookEdit.ids=[x.id];else if(list.length>=30){$('book-look-selected').textContent='最多选 30 个，请先取消一个风格。';return;}else list.push(x.id);markSelection();};card.append(b);
      if(follow||x.preview){const watch=el('button',follow?'播放成片':'预览参考片','book-link bl-watch');watch.type='button';watch.onclick=()=>lookPreview(x);card.append(watch);}
      grid.append(card);
    }
    markSelection();
  }
  async function editLooks(mode){
    if(!draft || draft.busy)return;
    const book=current,target=draft;
    if(mode==='smart'||mode==='random'||mode==='free'){draft.bookStyle.mode=mode;update();return;}
    if(!lookData||lookError||lookBook!==book.id||mode==='follow')await loadLooks(true);
    if(current!==book||draft!==target||target.busy||!lookData||lookError||lookDialog.open||!visible())return;
    const follow=mode==='follow',pref=draft.bookStyle;
    lookEdit={book,follow,mode,ids:follow?lookData.sources.filter(x=>x.id===pref.sourceJob).map(x=>x.id):pref.ids.filter(x=>lookStyle(x))};
    $('book-look-title').textContent=follow?'爆款延续':'指定风格';
    $('book-look-tip').textContent=follow?'只延续本书成片的版式和切镜节奏，使用新配音和新素材。':'参考片来自原图鉴，成片采用竖屏适配版。'+(batching()?'按选中顺序轮换，选满一轮后重复。':'多选时按口播匹配其中一种。');
    const g=$('book-look-group'),l=$('book-look-layout'),q=$('book-look-query');g.hidden=l.hidden=follow;q.value='';q.placeholder=follow?'搜索成片或版式':'搜索名称、编号或版式';
    g.replaceChildren(new Option('全部风格库',''));l.replaceChildren(new Option('全部竖屏版式',''));
    for(const [id,label] of Object.entries(lookData.groups))g.append(new Option(label,id));
    for(const [id,label] of new Map(lookData.styles.map(x=>[x.layout,x.layoutName])))l.append(new Option(label,id));
    showLookGrid();lookDialog.showModal();q.focus();
  }
  for(const b of modeBox.querySelectorAll('.book-modes button'))b.onclick=()=>editLooks(b.value);
  $('book-look-choose').onclick=()=>lookError?loadLooks(true):editLooks(draft.bookStyle.mode);
  $('book-look-query').oninput=showLookGrid;$('book-look-group').onchange=showLookGrid;$('book-look-layout').onchange=showLookGrid;
  $('book-look-clear').onclick=()=>{lookEdit.ids=[];markSelection();};
  $('book-look-close').onclick=()=>lookDialog.close();
  $('book-look-apply').onclick=()=>{if(!lookEdit.ids.length||current!==lookEdit.book||draft.busy)return;
    draft.bookStyle.mode=lookEdit.mode;if(lookEdit.follow)draft.bookStyle.sourceJob=lookEdit.ids[0];else draft.bookStyle.ids=lookEdit.ids.slice();
    lookDialog.close();update();
  };
  const serializeLook=p=>p.mode==='free'?{mode:'free',brief:(p.brief||'').trim()}:{mode:p.mode,ids:p.mode==='pick'?[...p.ids]:[],sourceJob:p.mode==='follow'?p.sourceJob:''};
  function update() {
    if(!visible())return;
    const ready=online && state.token && state.bookNarration;
    $('book-provider').textContent=directorReady() ? '满血 Codex · '+state.provider.model : '供应商设置';
    message('book-warning',!online ? '工作台连接中断，恢复后可以继续。' : state.token && (!state.bookNarration || !state.bookDirect) ? '此窗口连接的是旧版。请从桌面重新打开 CY·Studio，进入「图书剪辑 → 批量出片」。' : '');
    $('book-import').disabled=!ready || $('book-pdf').disabled;
    $('book-copy-pick').disabled=!ready;
    if(!current) {
      for(const card of $('book-grid').querySelectorAll('[data-book]')) {
        card.querySelector('.book-task-count').textContent=jobsFor(card.dataset.book).length+' 个任务';
      }
      return;
    }
    form.disabled=!!draft.busy;
    $('book-back').disabled=!!draft.busy;
    const auto=direct(), batch=batching(), free=isFree(), model=free || (!!state.provider.host && draft.useModel);
    $('book-create').disabled=!ready || draft.busy || (batch ? !draft.batch.rows.length || savingParallel : !draft.audio);
    $('book-modes').hidden=!state.bookDirect;
    $('book-batch-mode').hidden=!hasBatch();
    $('book-audio').multiple=auto && hasBatch();
    $('book-direct').setAttribute('aria-pressed',String(auto && !batch));
    $('book-batch-mode').setAttribute('aria-pressed',String(batch));
    $('book-steps').setAttribute('aria-pressed',String(!auto));
    $('book-single').hidden=batch;$('book-batch').hidden=!batch;
    $('book-guided-tools').hidden=auto;$('book-extra').hidden=!auto || batch;
    if(!draft.audio)$('book-audio-label').textContent=auto && hasBatch()?'选择或拖入配音，可多选':'点击或拖入配音文件';
    if(batch)showParallel();
    $('book-batch-progress').hidden=!(batch && draft.batch.running);
    showLooks(auto,batch);
    $('book-sound').hidden=!auto || !state.bookSoundProfiles;
    if(!$('book-sound').hidden)showSound();
    $('book-brain').hidden=!auto || free || !state.provider.host;$('book-use-model').checked=model;
    effort.hidden=auto && !model;
    $('book-mode-info').textContent=free && !batch?'上传配音，由 Codex 设计画面。成片可放入工程，也可以继续用对话修改。':batch?'每条配音单独出片。一次最多提交 '+state.bookBatch.maxItems+' 条，超出同时制作数量的会自动排队。':auto?(model?'由 '+state.provider.model+' 辅助分镜，素材与配音留在本机。':'上传配音即可自动剪到成片。'+(directorReady()?'完成后可在任务内让 Codex 修改。':'完成后可放入工程继续剪辑。')):'可选参考片或风格，先看排版和约 10 秒样片。';
    $('book-create').querySelector('span').textContent=batch?batchAction():auto?'一键出片':directorReady()?'生成排版':'准备本地素材';
    $('book-route').textContent=free?'口播分镜 → Codex 组合排版与动效 → 配乐与音效 → 导出成片':auto?'自动分镜 → 实拍与书页 → 动效配乐 → 导出成片':(draft.ref?'确认同一方案的 3 张关键帧':'从 A / B / C 中选版')+' → 确认样片 → 导出成片';
    if(freeSupported() && !freeEffort.parentNode)effort.append(freeEffort);
    if(!freeSupported() && freeEffort.parentNode)freeEffort.remove();
    const level=draft.effort || state.provider.reasoningEffort;
    const selected=effortKeys.includes(level)?level:level==='max'?(freeSupported()?'max':'xhigh'):'medium';
    if(effort.value!==selected)effort.value=selected;
    const jobs=filteredJobs(jobsFor(current.id).sort((a,b)=>b.created-a.created));
    $('book-count').textContent=jobs.length;
    renderJobList($('book-jobs'),jobs,bookCards);
    showRevisions(jobs);showReports(jobs);
  }
  // The editor catalog is read from disk. A long-running task service can still
  // report the previous final after a reviewed cut was imported into the editor.
  // Keep project previews separate from the task's original media and actions.
  const alternateCuts=new Map(), chosenCuts=new Map();
  let catalogRequest=0, lastCatalog=0;
  async function checkCuts(){
    const book=current;
    if(!book || !jobsFor(book.id).some(j=>j.batchId && j.editorProject))return;
    const seq=++catalogRequest;
    lastCatalog=Date.now();
    try{
      const {projects}=await api('/api/editor/projects');
      if(seq!==catalogRequest || current!==book || !visible())return;
      alternateCuts.clear();
      for(const p of projects){
        if(p.module!=='图书剪辑' || !/^[a-f0-9]{16}$/.test(p.id) || !/^final-[a-f0-9]{16}\.mp4$/.test(p.sourceFinal))continue;
        if(!alternateCuts.has(p.job))alternateCuts.set(p.job,[]);
        alternateCuts.get(p.job).push(p);
      }
      update();
    }catch{ /* A missing editor should not prevent normal task playback. */ }
  }
  const cutLabel=title=>title?.includes('优化版')?'优化版':title?.includes('修订版')?'修订版':'原版';
  function alternateFor(j){
    if(!j.batchId || j.status!=='done' || !j.final || !j.editorProject ||
       j.autoCut?.phase!=='final' || j.autoCut.pending || j.autoCut.running)return [];
    const history=j.finalVersions||[];
    // Show earlier approved cuts even once the service has loaded the new final.
    // An unpublished editor copy must never replace the active task automatically.
    return (alternateCuts.get(j.id)||[]).filter(p=>p.id!==j.editorProject && p.sourceFinal!==j.final &&
      !j.historyDeleted?.[p.sourceFinal] && p.fps>0 && Math.abs(p.frames/p.fps-j.seconds)<.15 &&
      (history.includes(p.sourceFinal) ? cutLabel(j.title)!=='原版' : p.created>j.completedAt && cutLabel(p.title)!=='原版'))
      .sort((a,b)=>b.created-a.created);
  }
  function showRevisions(jobs){
    for(const j of jobs){
      const item=bookCards.get(j.id);
      if(!item)continue;
      const others=alternateFor(j), currentCut={id:j.editorProject,title:j.title,created:j.completedAt};
      const choices=[...others,currentCut].sort((a,b)=>b.created-a.created);
      const latest=choices.find(c=>c===currentCut || !j.finalVersions?.includes(c.sourceFinal));
      const selected=choices.find(c=>c.id===chosenCuts.get(j.id))||latest;
      const p=selected===currentCut?null:selected;
      const key=others.length ? choices.map(c=>c.id).join(':')+'@'+selected.id : '';
      if((item.revisionKey||'')===key)continue;
      const row=item.node, detail=row.querySelector('.job-detail');
      if(!detail || row.querySelector('.task-codex')?.hasUnsavedChanges?.())continue;
      const prior=detail.querySelector('.guided-results');
      if(!prior || prior.querySelector('video')?.paused===false)continue;
      let panel;
      if(!p){
        panel=guidedResults(j);
      }else{
        panel=el('section','','guided-results');
        const v=el('video','','video'),url='/editor-original/'+p.id,label=cutLabel(p.title);
        v.controls=true;v.playsInline=true;v.dataset.version=p.sourceFinal;
        const note=batchMoviePreview(v,url,label,{...j,title:p.title});
        const download=el('a','','button');download.href=url;download.download=p.title+'.mp4';download.append(icon('download'),'下载'+label+' MP4');
        panel.append(el('h4',label+' · '+p.width+' × '+p.height+' · '+(p.frames/p.fps).toFixed(1)+' 秒'),v,note,el('div'),download,
          button('打开'+(label==='原版'?label:label.slice(0,-1))+'工程','folder-open',()=>window.openStudioProject(p.id,'book')));
      }
      for(const c of choices){
        if(c===selected)continue;
        const name=cutLabel(c.title),duplicates=choices.filter(v=>cutLabel(v.title)===name);
        const label=duplicates.length>1?name+' V'+(duplicates.length-duplicates.indexOf(c)):name;
        panel.append(button('查看'+label,'history',()=>{
          chosenCuts.set(j.id,c.id);panel.querySelector('video')?.pause();update();
        }));
      }
      for(const v of prior.querySelectorAll('video')){v.disposePreview?.();v.pause();v.removeAttribute('src');v.load();}
      prior.replaceWith(panel);item.revisionKey=key;
      const title=row.querySelector('.job-id h3');if(title)title.textContent=selected.title;
      const task=row.querySelector('.task-codex');if(task)task.hidden=!!p;
      const controls=row.querySelector('.task-controls');if(controls)controls.hidden=!!p;
      const work=row.querySelector('.job-workspace');if(work)work.style.gridTemplateColumns=p?'minmax(0,1fr)':'';
      const meta=row.querySelector('.job-meta');if(meta)meta.hidden=!!p;
      icons();
    }
  }
  const filter=$('book-batch-select');
  filter.onchange=()=>{draft.selectedBatch=filter.value;update();};
  function filteredJobs(jobs){
    const batches=new Map();
    for(const j of jobs)if(j.batchId && !batches.has(j.batchId))batches.set(j.batchId,j);
    $('book-batch-filter').hidden=!batches.size;
    const key=current.id+':'+Array.from(batches.keys()).join(':');
    if(filter.dataset.key!==key){
      filter.dataset.key=key;
      filter.replaceChildren(new Option('全部任务',''));
      for(const [id,j] of batches){
        const date=new Date(j.created*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
        filter.append(new Option(date+' · '+j.batchSize+' 条 · '+id.slice(-4),id));
      }
    }
    filter.value=batches.has(draft.selectedBatch)?draft.selectedBatch:'';
    const list=filter.value ? jobs.filter(j=>j.batchId===filter.value).sort((a,b)=>a.batchIndex-b.batchIndex) : jobs;
    const queued=list.filter(j=>j.status==='queued').length;
    $('book-batch-cancel').hidden=!filter.value || !queued;
    $('book-batch-result').textContent='已导出 '+list.filter(j=>j.status==='done'&&j.final).length+' · 制作中 '+list.filter(j=>j.status==='working').length+' · 排队 '+queued+' · 失败或取消 '+list.filter(j=>j.status==='error').length;
    return list;
  }
  $('book-batch-cancel').onclick=async e=>{
    const id=filter.value,control=e.currentTarget;
    if(!id || control.disabled)return;
    control.disabled=true;
    try{
      const result=await api('/api/book-batch/cancel',{batchId:id});
      notice('已取消本批 '+result.cancelled+' 条排队任务。制作中的视频会继续完成。',true);
      await refresh(true);
    }catch(e){notice(e.message);}finally{control.disabled=false;}
  };
  function releaseCards(){
    bookCards.forEach(releaseJobCard); bookCards.clear();
    $('book-jobs').replaceChildren();
  }
  function releaseAudio(){
    listen.pause();
    if(audioURL) URL.revokeObjectURL(audioURL);
    audioURL='';listen.removeAttribute('src'); listen.load();
  }
  function drawShelf(){
    current=null;draft=null;desk.hidden=true;shelf.hidden=false;
    releaseCards();releaseAudio();releasePicture();releaseBatch();
    const grid=$('book-grid');grid.replaceChildren();
    for(const book of library){
      const tile=el('button','','book-tile');tile.type='button';tile.dataset.book=book.id;
      const thumb=el('span','','book-thumb'), img=el('img');
      img.src='/book-media/'+book.id+'/page/'+(book.coverPage || 1)+'.jpg';img.alt='';img.loading='lazy';
      img.onerror=()=>{thumb.replaceChildren(icon('book-open'));icons();};thumb.append(img);
      const info=el('span','','book-info');
      info.append(el('span',book.pageCount+' 页','meta'),el('strong',book.title),el('span','0 个任务','book-task-count'));
      tile.append(thumb,info,icon('arrow-up-right'));tile.onclick=()=>choose(book);grid.append(tile);
    }
    if(!library.length)grid.append(el('p','导入第一本书的 PDF，再用配音制作图书动画。','empty'));
    update();icons();
  }
  async function loadShelf(){
    const key=++request;
    message('book-import-status','正在读取书架…',true);
    try {
      const result=await api('/api/books');
      if(key!==request)return;
      library=result.books; message('book-import-status');
      drawShelf();
    }catch(e){ if(key===request)message('book-import-status',e.message); }
  }
  function choose(book){
    ++request;releaseCards();current=book;
    if(!draftsByBook.has(book.id)) draftsByBook.set(book.id,blank());
    draft=draftsByBook.get(book.id);
    $('book-title').textContent=book.title; $('book-pages').textContent=book.pageCount+' 页';
    shelf.hidden=true;desk.hidden=false;
    notice();populate();window.scrollTo(0,0);checkCuts();
  }
  $('book-back').onclick=()=>{drawShelf();loadShelf();};
  $('book-import').onclick=()=>$('book-pdf').click();
  $('book-pdf').onchange=async e=>{
    const field=e.target,file=field.files[0];field.value=''; if(!file)return;
    field.disabled=true;update();message('book-import-status','正在导入 '+file.name+'…',true);
    try {
      const book=await api('/api/books',file);
      library.unshift(book);message('book-import-status');
      if(!current)choose(book);
    }catch(err){message('book-import-status',err.message);}
    finally{field.disabled=false;update();}
  };
  // A direct local link may open the matching book. It never submits files or changes settings.
  const batchLink=new URLSearchParams(location.search).get('batchBook');
  let linkedBook=/^[0-9a-f]{16}$/.test(batchLink || '') && location.hash==='#book-edit' ? batchLink : '';
  function openLinkedBatch(){
    if(!linkedBook || !visible() || !mounted || !hasBatch())return;
    const book=library.find(item=>item.id===linkedBook);
    if(!book || current)return;
    linkedBook='';choose(book);
    const selected=new URLSearchParams(location.search).get('batchId');
    if(selected && jobsFor(book.id).some(j=>j.batchId===selected))draft.selectedBatch=selected;
    setMode('batch');
    if(draft.selectedBatch)requestAnimationFrame(()=>$('book-batch-filter').scrollIntoView({block:'start'}));
  }
  window.mountBookStudio=()=>{
    if(!mounted){mounted=true;loadShelf().then(openLinkedBatch);}
    else if(current)checkCuts();
    update();
  };
  window.hideBookStudio=()=>{listen.pause();releaseCards();};
  window.openBookTask=async job=>{
    if(location.hash!=='#book-edit'){
      history.pushState(null,'','#book-edit');showStudioPage();
    }
    if(!library.some(b=>b.id===job.bookId))await loadShelf();
    const book=library.find(b=>b.id===job.bookId);
    if(!book)throw new Error('未找到这项任务的书籍。');
    choose(book);
    draft.selectedBatch=job.batchId || '';update();
    bookCards.get(job.id)?.node.scrollIntoView({block:'center'});
  };
  document.addEventListener('workspace-state',()=>{
    online=true;openLinkedBatch();update();
    if(current && visible() && !document.hidden && Date.now()-lastCatalog>30000)checkCuts();
  });
  document.addEventListener('workspace-offline',()=>{online=false;update();});

  function showCopy(){
    const n=draft.copy.trim().length;
    $('book-copy-info').textContent=n ? [draft.fileName,n+' 字'].filter(Boolean).join(' · ') : '不传原稿也可以，系统会在本机转写配音。';
    $('book-clear').hidden=!draft.copy;
  }
  function drawRefs(){
    const refs=$('book-refs');refs.replaceChildren();
    for(const [key,label] of [['style',draft.style?.name],['ref',draft.ref?.file.name]]){
      if(!label)continue;
      const row=el('div','','book-picked');
      row.append(el('span',label),button('移除 '+label,'x',()=>{draft[key]=null;drawRefs();},'icon-only',true));
      if(key==='ref')row.append(inputsFor(draft.ref,'图书参考片'));
      refs.append(row);
    }
    update();icons();
  }
  function showAudio(){
    releaseAudio();
    const file=draft.audio;
    $('book-player').hidden=!file;
    $('book-audio-label').textContent=file?file.name:'点击或拖入配音文件';
    $('book-audio-tip').textContent=file?'点击更换配音':'MP3 / WAV / M4A / AAC / FLAC / OGG / OPUS';
    if(file){audioURL=URL.createObjectURL(file);listen.src=audioURL;}
    update();
  }
  function populate(){
    copy.value=draft.copy;brief.value=draft.bookStyle.brief || '';effort.value=draft.effort || 'medium';
    showCopy();showAudio();drawPicture();drawRefs();drawBatch();
  }
  function setAudio(file){
    if(!file || draft.busy)return;
    if(!/\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.name))return notice('请上传支持的音频格式。');
    if(!file.size || file.size>3000000000)return notice('文件为空或超过 3 GB。');
    notice();draft.audio=file;showAudio();
  }
  function setRef(file){
    if(!file || draft.busy)return;
    if(!file.history && !file.galleryId && !videoExt.test(file.name))return notice('参考片支持 MP4、MOV、MKV、M4V、WebM。');
    draft.ref={file};drawRefs();
  }
  function bindPick(trigger,field,fn){
    $(trigger).onclick=()=>$(field).click();
    $(field).onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)fn(file);};
  }
  function fromSingle(files){
    if(!files.length || draft.busy)return;
    if(files.length===1)return setAudio(files[0]);
    if(!direct() || !hasBatch())return notice('每条视频选择一个音频文件。');
    setMode('batch');addToBatch(files);
    if((draft.audio || draft.copy || draft.insert) && $('book-notice').hidden)notice('原来的单条素材保留在「一键出片」，不会加入本批。',true);
  }
  $('book-drop').onclick=()=>$('book-audio').click();
  $('book-audio').onchange=e=>{const files=[...e.target.files];e.target.value='';fromSingle(files);};
  bindPick('book-insert','book-insert-file',file=>{
    if(!file.size || file.size>20000000 || !/\.(jpe?g|webp|png)$/i.test(file.name))return notice('图片支持 JPG、PNG、WebP，最大 20 MB。');
    draft.insert=file;draft.label=draft.at='';drawPicture();notice();
  });
  bindPick('book-ref','book-ref-file',setRef);
  $('book-no-audio').onclick=()=>{draft.audio=null;showAudio();};
  $('book-drop').ondragover=e=>{e.preventDefault();$('book-drop').classList.add('over');};
  $('book-drop').ondragleave=()=>$('book-drop').classList.remove('over');
  $('book-drop').ondrop=e=>{
    e.preventDefault();$('book-drop').classList.remove('over');
    fromSingle([...e.dataTransfer.files]);
  };
  copy.oninput=()=>{draft.copy=copy.value;if(!draft.copy)draft.fileName='';showCopy();};
  $('book-clear').onclick=()=>{draft.fileName=copy.value=draft.copy='';showCopy();copy.focus();};
  bindPick('book-copy-pick','book-copy-file',async file=>{
    const target=draft;
    target.busy=true;update();notice('正在读取文案…',true);
    try {
      const {text}=await api('/api/book-copy',file);
      target.copy=text;target.fileName=file.name;
      if(draft===target){copy.value=text;showCopy();notice();}
    }catch(e){if(draft===target)notice(e.message);}
    finally{target.busy=false;update();}
  });
  $('book-gallery').onclick=()=>openGallery({title:current.title,onChoose(entry,mode){
    if(mode==='codex'){draft.style={id:entry.id,name:entry.name};drawRefs();}
    else setRef({galleryId:entry.id,name:'图鉴 · '+entry.name});
  }});
  $('book-history').onclick=()=>openHistory({title:current.title,onChoose:setRef});
  // Batch drafts stay with their book; polling refreshes capacity, never the file controls.
  const parallel=$('book-batch-parallel'),batchList=$('book-batch-list');
  let savingParallel=false;
  const batchURLs=[];
  function newBatch(){return {rows:[],script:new Map(),insert:new Map(),running:false,stop:false};}
  function batchAction(){
    const b=draft.batch;
    if(b.running)return '正在提交…';
    if(!b.rows.length)return '批量出片';
    return (b.rows.every(row=>row.error)?'重试 ':'提交 ')+b.rows.length+' 条';
  }
  function showParallel(){
    const capacity=state.bookBatch;
    if(parallel.options.length!==capacity.maxParallel+1){
      parallel.replaceChildren(new Option('自动（推荐）','auto'));
      for(let i=1;i<=capacity.maxParallel;i++)parallel.append(new Option(i+' 条',String(i)));
    }
    parallel.disabled=savingParallel || !online;
    if(!savingParallel)parallel.value=String(capacity.mode);
    const limit=Math.max(0,capacity.target-capacity.otherActive);
    const capacityText=!limit || capacity.active>limit?'暂缓启动新任务':'当前可并行 '+limit+' 条';
    $('book-batch-stats').textContent=capacityText+' · 制作中 '+capacity.active+' · 排队 '+capacity.queued;
    $('book-batch-reason').textContent=[capacity.reason,capacity.availableGB>0?'内存余量 '+Number(capacity.availableGB).toFixed(1)+' GB':'',Number.isFinite(capacity.diskFreeGB)?'可用磁盘 '+capacity.diskFreeGB+' GB':'',capacity.otherActive>0?'其他任务占用 '+capacity.otherActive+' 路':''].filter(Boolean).join(' · ');
    $('book-batch-enroll').checked=draft.batchEnroll;
    $('book-batch-archive').hidden=draft.batch.rows.length===1 && !draft.batch.rows[0].batchMeta;
    $('book-batch-hint').textContent=draft.batch.rows.length?'继续添加配音、文案或截图':'点击或拖入多条配音';
  }
  $('book-batch-enroll').onchange=e=>{draft.batchEnroll=e.target.checked;};
  parallel.onchange=async()=>{
    if(savingParallel || !hasBatch())return;
    const mode=parallel.value;
    savingParallel=true;update();notice();
    try{
      state.bookBatch=await api('/api/book-batch/settings',{mode});
      await refresh(true);
    }catch(e){notice('并发设置未保存：'+e.message);}
    finally{savingParallel=false;update();}
  };
  const fileRules={
    audio:{ext:/\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i,limit:3000000000,tip:'配音最大 3 GB'},
    script:{ext:/\.(txt|docx|md)$/i,limit:12000000,tip:'文案最大 12 MB'},
    insert:{ext:/\.(jpe?g|png|webp)$/i,limit:20000000,tip:'图片最大 20 MB'}
  };
  function validatePart(file,kind){
    const rule=fileRules[kind];
    if(!rule || !rule.ext.test(file.name))return '格式不支持';
    if(!file.size)return '空文件';
    return file.size>rule.limit?rule.tip:'';
  }
  function addToBatch(files){
    if(!batching() || draft.busy || !files.length)return;
    const b=draft.batch, max=state.bookBatch.maxItems, ignored=[];
    for(const file of files){
      const kind=Object.keys(fileRules).find(k=>fileRules[k].ext.test(file.name));
      const error=validatePart(file,kind),id=fileId(file);
      if(error){ignored.push(file.name+'（'+error+'）');continue;}
      if(kind==='audio'){
        if(b.rows.some(row=>fileId(row.audio)===id)){ignored.push(file.name+'（已添加）');continue;}
        if(b.rows.length>=max){ignored.push(file.name+'（每批最多 '+max+' 条）');continue;}
        b.rows.push({audio:file,at:'',label:'',text:'',error:''});
      }else b[kind].set(id,file);
    }
    notice(ignored.length?'已跳过 '+ignored.length+' 个文件：'+ignored.slice(0,3).join('、')+(ignored.length>3?'…':''):'');
    drawBatch();update();
  }
  $('book-batch-drop').onclick=()=>$('book-batch-files').click();
  $('book-batch-files').onchange=e=>{const files=[...e.target.files];e.target.value='';addToBatch(files);};
  $('book-batch-drop').ondragover=e=>{e.preventDefault();e.currentTarget.classList.add('over');};
  $('book-batch-drop').ondragleave=e=>e.currentTarget.classList.remove('over');
  $('book-batch-drop').ondrop=e=>{e.preventDefault();e.currentTarget.classList.remove('over');addToBatch([...e.dataTransfer.files]);};
  $('book-batch-clear').onclick=()=>{
    if(draft.busy)return;
    draft.batch=newBatch();notice();drawBatch();update();
  };
  function uniqueNumber(file){
    const nums=stem(file.name).match(/\d+/g);
    return nums?.length===1?nums[0].replace(/^0+(?=\d)/,''):null;
  }
  function matchedPart(b,row,kind){
    if(row[kind]!==undefined)return row[kind]; // explicit selection or explicit omission
    const files=[...b[kind].values()];
    for(const key of [f=>stem(f.name),uniqueNumber]){
      const value=key(row.audio);
      if(!value)continue;
      const matches=files.filter(file=>key(file)===value);
      if(!matches.length)continue;
      if(matches.length!==1 || b.rows.filter(r=>key(r.audio)===value).length!==1)return null;
      return matches[0];
    }
    return null;
  }
  function releaseBatch(){
    batchList.replaceChildren();
    for(const url of batchURLs)URL.revokeObjectURL(url);
    batchURLs.length=0;
  }
  function batchURL(file){
    const url=URL.createObjectURL(file);batchURLs.push(url);return url;
  }
  function partPicker(b,row,kind,index){
    const group=el('div','','book-batch-part'),line=el('div','','book-batch-line'),menu=el('select');
    const isCopy=kind==='script',name=isCopy?'文案':'截图',file=matchedPart(b,row,kind);
    const label='第 '+index+' 条'+name;
    menu.setAttribute('aria-label',label);
    menu.append(new Option((file && row[kind]===undefined)?'已配对 · '+file.name:'自动配对'+name,''),new Option('不使用'+name,'none'));
    if(isCopy)menu.append(new Option('粘贴文案','text'));
    for(const [id,f] of b[kind])menu.append(new Option(f.name,id));
    menu.value=isCopy && row.paste?'text':row[kind]===undefined?'':file?fileId(file):'none';
    menu.title=menu.selectedOptions[0]?.text || '';
    const choose=(selection,paste=false)=>{
      if(draft?.batch!==b || draft.busy || !b.rows.includes(row))return;
      if(isCopy)row.paste=paste;
      else row.at=row.label='';
      row[kind]=selection;row.error='';redraw();
      if(paste)batchList.children[index-1]?.querySelector('textarea')?.focus();
    };
    menu.onchange=()=>choose(menu.value===''?undefined:b[kind].get(menu.value) || null,menu.value==='text');
    const add=el('button','选择'+name,'book-link');add.type='button';add.setAttribute('aria-label','选择'+label);
    add.onclick=()=>pick($(isCopy?'book-copy-file':'book-insert-file').accept,f=>{
      if(draft?.batch!==b || draft.busy)return;
      const error=validatePart(f,kind);if(error)return notice(f.name+'：'+error);
      b[kind].set(fileId(f),f);choose(f);
    });
    line.append(menu,add);group.append(line);
    if(isCopy && row.paste){
      const text=el('textarea');text.rows=3;text.maxLength=40000;text.placeholder='粘贴本条配音对应的原稿';
      text.value=row.text;text.setAttribute('aria-label','粘贴'+label);text.oninput=()=>{row.text=text.value;};group.append(text);
    }
    if(!isCopy && file){
      const details=el('div','','book-batch-details'),img=el('img'),at=el('input'),note=el('input');
      img.src=batchURL(file);img.loading='lazy';img.alt=file.name;
      at.type='number';at.min='0';at.max='1799.99';at.step='0.01';at.value=row.at;at.placeholder='自动（秒）';
      at.setAttribute('aria-label',label+'出现时间（秒）');at.title='出现时间（秒），留空自动匹配';
      at.oninput=()=>{row.at=at.value;};
      note.type='text';note.maxLength=32;note.value=row.label;note.placeholder='图片说明';note.setAttribute('aria-label',label+'说明');
      note.oninput=()=>{row.label=note.value;};details.append(img,at,note);group.append(details);
    }
    return group;
  }
  function redraw(){notice();drawBatch();update();}
  function drawBatch(){
    const scroll=batchList.scrollTop;
    releaseBatch();if(!batching())return;
    const b=draft.batch,used=new Set();let copies=0,pics=0;
    b.rows.forEach((row,i)=>{
      const script=matchedPart(b,row,'script'),insert=matchedPart(b,row,'insert');
      if(script || row.paste)copies++;if(insert)pics++;
      if(script)used.add(script);if(insert)used.add(insert);
      const item=el('div','','book-batch-row'),head=el('div','','book-batch-head'),index=i+1;
      const name=el('strong',row.audio.name),status=el('span',row.error || '待提交','book-batch-state');
      status.classList.toggle('error',!!row.error);name.title=row.audio.name;
      const remove=el('button','移除','book-link');remove.type='button';remove.setAttribute('aria-label','移除第 '+index+' 条');
      remove.onclick=()=>{if(!draft.busy){b.rows.splice(i,1);redraw();}};
      head.append(el('span',String(index).padStart(2,'0'),'book-batch-index'),name,status);
      item.append(head,partPicker(b,row,'script',index),partPicker(b,row,'insert',index),remove);batchList.append(item);
    });
    batchList.scrollTop=scroll;
    const unused=[...b.script.values(),...b.insert.values()].filter(f=>!used.has(f)).map(f=>f.name);
    $('book-batch-summary').hidden=!b.rows.length && !unused.length;
    $('book-batch-count').textContent=b.rows.length+' 条配音';
    $('book-batch-pairs').textContent='配有文案 '+copies+' 条 · 配有截图 '+pics+' 条';
    const unmatched=$('book-batch-unmatched');unmatched.hidden=!unused.length;
    unmatched.textContent=unused.length?'未使用 '+unused.length+' 个文件：'+unused.slice(0,3).join('、')+(unused.length>3?'…':'')+'。可在对应行手动选择。':'';
    unmatched.title=unused.join('、');
    if(b.running)showBatchProgress(b);
  }
  // A lost response can mean the renderer is already running. Check that job before retrying.
  async function checkSubmission(target){
    const pending=target.pending;
    try{
      const job=(await api('/api/state')).jobs.find(j=>j.id===pending.id);
      if(!job)throw new Error();
      if(job.status==='draft')await jobApi(job,'discard',{});
      target.pending=null;
      return ['draft','discarded'].includes(job.status)?null:job;
    }catch{throw new Error('尚未确认提交结果，恢复连接后重试会先核对原任务。');}
  }
  async function submitBook(book,target,auto,provider,ack,level,batchMeta={}){
    if(target.pending){
      const existing=await checkSubmission(target);
      if(existing)return existing;
    }
    const free=auto && target.bookStyle.mode==='free';
    if(free && (!ack || !freeReady() || provider.revision!==state.provider.revision))throw new Error('Codex 配置已变更，请确认模型后重新提交。');
    let job;
    try {
      const title=(!batchMeta.batchId && target.copy.trim().split(/\r?\n/)[0].slice(0,38)) || target.audio.name.replace(/\.[^.]+$/,'');
      job=await api('/api/jobs',{title,bookId:book.id,...batchMeta});
      if(job.bookId!==book.id)throw new Error('请重新启动 Studio 以使用图书剪辑。');
      if(batchMeta.batchId && job.status!=='draft')return job;
      await jobApi(job,'audio',target.audio);
      if(target.copy.trim())await jobApi(job,'script',new File([target.copy.trim()],'配音原稿.txt',{type:'text/plain'}));
      if(auto && target.insert)await jobApi(job,'insert',target.insert);
      const file=auto?null:target.ref?.file;
      if(file?.galleryId)await jobApi(job,'gallery-reference',{id:file.galleryId});
      else if(file?.history)await jobApi(job,'history-reference',file.history);
      else if(file)await jobApi(job,'reference',file);
      target.pending=job;
      await jobApi(job,'prepare-codex',{guided:!auto,bookMode:auto?'auto':'guided',ack,providerRevision:ack?provider.revision:null,effort:level,
        ...(batchMeta.batchId ? {batchEnroll:target.batchEnroll} : {}),
        ...(auto && (free || state.bookStyleVersion) ? {bookStyle:serializeLook(target.bookStyle)} : {}),
        ...(auto && state.bookSoundProfiles ? {soundProfile:target.soundProfile} : {}),
        ...(auto && state.bookSoundSearch===true ? {soundOnline:target.soundOnline && target.soundProfile!=='off'} : {}),
        ...(auto ? {insertAt:target.insert && target.at!==''?Number(target.at):null,insertLabel:target.insert?target.label.trim():''} :
          {codexStyle:target.style?.id || null,refStart:target.ref?.refStart ?? null,refEnd:target.ref?.refEnd ?? null})});
      target.pending=null;
      return job;
    }catch(error){
      if(target.pending){
        const submitted=await checkSubmission(target);
        if(submitted)return submitted;
      }else if(job)await jobApi(job,'discard',{}).catch(()=>{});
      throw error;
    }
  }

  function showBatchProgress(b){
    if(draft?.batch!==b)return;
    const meter=$('book-batch-meter');meter.max=b.rows.length;meter.value=b.finished;
    $('book-batch-stop').disabled=b.stop || b.finished+1>=b.rows.length;
    $('book-batch-current').textContent=(b.stop?'本条结束后停止 · ':'正在提交 · ')+b.finished+'/'+b.rows.length+' 已处理，'+b.accepted+' 条已提交';
    b.rows.forEach((row,i)=>{
      const status=batchList.children[i]?.querySelector('.book-batch-state');
      if(!status)return;
      status.textContent=row.error || (row.sent?'已提交':i===b.finished?'提交中':'待提交');
      status.classList.toggle('error',!!row.error);
    });
  }
  $('book-batch-stop').onclick=()=>{
    const b=draft?.batch;
    if(b?.running){b.stop=true;showBatchProgress(b);}
  };
  async function submitBatch(){
    const target=draft,b=target.batch,book=current,provider=state.provider,level=effort.value;
    if(!b.rows.length || target.busy || savingParallel || !online || !state.bookNarration)return;
    if(b.rows.length>state.bookBatch.maxItems)return notice('本批超过上限，请减少配音数量。');
    const invalid=batchList.querySelector('input:invalid');
    if(invalid){invalid.reportValidity();return;}
    const size=b.rows.length;
    const free=isFree();
    const ack=free?confirmFreeBook(provider,size):!!provider.host && target.useModel && confirm('将本批 '+size+' 条配音的转写和书名发送给 '+provider.host+' 的 '+provider.model+' 辅助分镜？原音频、图片和 PDF 留在本机。取消则整批使用本地分镜。');
    if(free && !ack)return;
    const batchId=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
    // Resolve against the full selection once: removing a successful row must not change an ambiguous match.
    const existingBatch=b.rows.every(row=>row.batchMeta && row.batchMeta.batchId===b.rows[0].batchMeta.batchId);
    for(const [i,row] of b.rows.entries()){
      if(!existingBatch)row.batchMeta=size>1?{batchId,batchIndex:i+1,batchSize:size}:undefined;
      row.script=matchedPart(b,row,'script');row.insert=matchedPart(b,row,'insert');
      row.error='';row.sent=false;
    }
    Object.assign(b,{running:true,stop:false,finished:0,accepted:0});target.busy=true;
    notice();update();showBatchProgress(b);
    try{
      for(const [i,row] of b.rows.entries()){
        if(b.stop)break;
        try{
          const text=row.paste?row.text:row.script?(await api('/api/book-copy',row.script)).text:'';
          if(row.paste && !text.trim())throw new Error('请粘贴文案或选择不使用文案。');
          row.copy=text;row.bookStyle=serializeLook(target.bookStyle);row.soundProfile=target.soundProfile;row.soundOnline=target.soundOnline;
          row.batchEnroll=target.batchEnroll;
          await submitBook(book,row,true,provider,ack,level,row.batchMeta);
          row.sent=true;b.accepted++;
        }catch(e){row.error=e.message;}
        b.finished++;showBatchProgress(b);
      }
    }finally{
      const errors=b.finished-b.accepted,left=size-b.finished;
      const submittedBatch=b.rows.find(row=>row.sent)?.batchMeta?.batchId || '';
      b.rows=b.rows.filter(row=>!row.sent);
      b.running=false;target.busy=false;
      if(b.accepted)target.selectedBatch=submittedBatch;
      if(!b.rows.length)target.batch=newBatch();
      if(draft===target){
        drawBatch();update();
        notice('已提交 '+b.accepted+' 条，可在本书任务查看。'+(errors?errors+' 条失败，修正后可重试。':'')+(left?'已停止，'+left+' 条尚未提交。':''),!errors);
      }
      await refresh(true);
    }
  }
  $('book-create').onclick=async()=>{
    if(isFree() && !freeReady())return notice('请先连接可用的 Codex 模型，或选择其他画面风格。');
    if(direct()&&state.bookStyleVersion&&!validLook())return notice('请重新选择可用的画面风格或历史成片。');
    if(batching())return submitBatch();
    if(!draft.audio || draft.busy || !state.bookNarration)return;
    const auto=direct();
    if(auto && draft.insert && (!$('book-insert-at').validity.valid || (draft.at!=='' && Number.isFinite(listen.duration) && Number(draft.at)>=listen.duration)))return notice('截图出现时间须在配音时长以内。');
    if(!auto && !timesValid(draft.ref))return notice('参考片的时间需要在 0 到 1800 秒之间，结束晚于起始。');
    const provider=state.provider;
    const free=isFree();
    const ack=free?confirmFreeBook(provider):auto ? (!!provider.host && draft.useModel && confirm('将本条配音转写和书名发送给 '+provider.host+' 的 '+provider.model+' 辅助分镜？原音频、图片和 PDF 留在本机。取消则使用本地分镜。')) : directorReady() && confirm('向 '+provider.host+' 的 '+provider.model+' 发送旁白转写、配音原稿（如有）、选取的书页内容和必要截图，制作'+(draft.ref?'同一方案的三张关键帧':'三套排版')+'？原音频和完整 PDF 留在本机。取消则仅准备本地素材。');
    if(free && !ack)return;
    const book=current, target=draft, level=effort.value;
    target.busy=true;update();notice('正在导入文案配音…',true);
    try {
      const job=await submitBook(book,target,auto,provider,ack,level);
      const next={...blank(),selectedBatch:'',batch:target.batch,batchEnroll:target.batchEnroll,bookStyle:target.bookStyle,mode:target.mode,soundProfile:target.soundProfile,soundOnline:target.soundOnline,useModel:target.useModel,effort:target.effort};draftsByBook.set(book.id,next);
      if(draft===target){draft=next;populate();notice(auto?'已开始自动剪辑，完成后在下方直接看成片。':ack?'已提交，将按旁白时间生成排版。':'配音已提交，可在下方查看转写结果并生成排版。',true);}
      await refresh(true);
      if(current===book && visible())bookCards.get(job.id)?.node.scrollIntoView({block:'nearest'});
    }catch(err){
      if(current===book)notice(err.message);
    }finally{target.busy=false;update();}
  };
})();
