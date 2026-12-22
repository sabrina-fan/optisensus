'use strict';

const codexDrafts = new Map();
const codexUrl = (id,file) => '/codex-media/'+id+'/'+encodeURIComponent(file);
const referenceLayout = job => job.autoCut?.layoutMode==='reference' || (!job.autoCut?.layoutMode && !!job.input?.reference);

function processStills(job, files, panel) {
  if(!panel || !['start','layout'].includes(job.autoCut?.phase))return;
  let section=panel.querySelector('.guided-process');
  if(job.autoCut.phase==='layout' && !job.autoCut.pending){section?.remove();return;}
  const accepted=new Set(job.autoCut.options?.map(x=>x.file) || []);
  const rows=files.filter(x=>!accepted.has(x.file));
  if(!rows.length){section?.remove();return;}
  const key=JSON.stringify(rows);
  if(section?.dataset.key===key)return;
  if(!section){section=el('section','','guided-process');panel.append(section);}
  section.dataset.key=key;
  const grid=el('div','','guided-layouts');
  for(const {file} of rows){
    const item=el('div','','guided-layout'),shot=el('button','','guided-shot'),im=el('img');
    shot.type='button';shot.title='放大 '+file;im.src=codexUrl(job.id,file);im.alt=file;shot.append(im);
    shot.onclick=()=>{$('zoom').src=im.src;$('zoom').alt=file;$('lightbox').showModal();};
    item.append(shot,el('p',file,'meta'));grid.append(item);
  }
  section.replaceChildren(el('h4',referenceLayout(job)?'制作中截图 · 尚未提交确认':'制作中截图 · 尚未提交选版'),grid);
}

// A batch can hold 30 long clips. Load the first frame near the viewport, not all videos at once.
function batchMoviePreview(player, url, label, job) {
  const note=el('div','','meta');note.setAttribute('role','status');
  const retry=button('重新加载预览','refresh-cw',()=>{attempt=0;load();});
  const caption=el('span');note.append(caption,retry);
  let observer=null,timer=null,attempt=0,disposed=false;
  const show=(msg,failed=false)=>{caption.textContent=msg;retry.hidden=!failed;note.hidden=!msg;};
  function load(){
    if(disposed)return;
    observer?.disconnect();clearTimeout(timer);
    show(attempt?'正在重试预览…':'正在加载预览…');
    player.preload='metadata';
    player.src=url+(attempt?'?preview='+Date.now():'');
    player.load();
  }
  player.setAttribute('aria-label',label+' · '+job.title);
  player.onloadeddata=()=>{clearTimeout(timer);show('');};
  player.onplay=()=>{
    player.closest('#book-jobs')?.querySelectorAll('video.video').forEach(v=>{if(v!==player && !v.paused)v.pause();});
  };
  player.onerror=()=>{
    if(disposed || !player.hasAttribute('src'))return;
    clearTimeout(timer);
    if(attempt++===0){show('预览连接中断，正在重试…');timer=setTimeout(load,650);}
    else show('预览加载失败。可重试，或打开目录查看 MP4。 ',true);
  };
  player.disposePreview=()=>{disposed=true;observer?.disconnect();clearTimeout(timer);player.onerror=player.onplay=player.onloadeddata=null;};
  if (job.batchSize<=4 || !('IntersectionObserver' in window))load();
  else {
    show('');player.preload='none';
    observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))load();},{rootMargin:'800px 0px'});
    observer.observe(player);
  }
  return note;
}

function guidedResults(job) {
  const flow=job.autoCut, panel=el('section','','guided-results');
  const reference=referenceLayout(job);
  panel.setAttribute('aria-label','当前任务剪辑预览');
  if(job.audioRole==='narration' && job.cueCount) {
    if(job.copyMode==='mismatch')panel.append(el('p','原稿与配音差异较大，已采用实际旁白。可直接向 Codex 提出字幕修改。','message'));
    if(!job.finalSrt)panel.append(link(job,'master.srt','旁白字幕 SRT'));
  }
  if(flow.error) panel.append(el('p',flow.error,'message'));
  if(flow.notice) panel.append(el('p',flow.notice,'meta'));
  if(job.bookMode==='auto' && flow.phase==='final' && job.directReport?.version===flow.final?.version && job.directReport){
    const r=job.directReport,info=el('div','','book-result-info');
    const sound=r.soundProfile==='off'?'音效已关闭':r.soundProfile==='soft'?'轻柔音效':r.soundProfile==='natural'?(Number.isInteger(r.soundClips)?'自动匹配':'自然音效'):'';
    const audio=r.mix?['人声','配乐',sound,r.soundProfile!=='off' && r.sounds?r.sounds+' 处拟音':''].filter(Boolean).join(' · '):'原声';
    const sources=r.mix && r.soundClips>0?r.soundClips+' 种音效片段'+(r.soundOnlineHits>0?' · '+r.soundOnlineHits+' 处命中开放库':''):'';
    for(const t of [r.mode,r.design,r.music&&'配乐：'+r.music,r.shots+' 个镜头',r.videos+' 段实拍',r.pages+' 张书页',audio,sources,r.verified?'已检查音画时长与解码':''])if(t)info.append(el('span',t));
    panel.append(info);
    for(const tip of r.notes||[])panel.append(el('p',tip,'book-feedback'));
  }
  if(flow.options?.length) {
    const picks=el('div','','guided-layouts');
    const selected=flow.sample?.selected;
    for(const {slot,file,recipe} of flow.options) {
      const item=el('div','','guided-layout');
      const title=(reference?'关键帧 '+(flow.options.findIndex(x=>x.slot===slot)+1):slot)+' · '+recipe.label;
      const shot=el('button','','guided-shot'); shot.type='button'; shot.title='放大 '+title;
      const im=el('img'); im.src=codexUrl(job.id,file); im.alt=title;
      shot.append(im);
      shot.onclick=()=>{ $('zoom').src=im.src; $('zoom').alt=title; $('lightbox').showModal(); };
      item.append(shot,el('strong',title),el('p',recipe.reason,'meta'));
      if(recipe.referenceNote) item.append(el('p',recipe.referenceNote,'meta'));
      if(!reference && selected===slot) item.dataset.selected='true';
      picks.append(item);
    }
    panel.append(el('h4',reference?'参考风格 · 关键帧确认':'A / B / C 排版'),picks);
  } else if(flow.phase!=='final') {
    panel.append(el('p',flow.pending?'正在制作排版…':'尚未生成排版。','meta'));
  }
  const sample=flow.sample;
  const showVideo=(filename, url, label, version)=>{
    const player=el('video','','video');
    player.controls=true; player.playsInline=true;
    const note=job.batchId ? batchMoviePreview(player,url,label,job) : null;
    if(!note){player.preload='metadata';player.src=url;}
    player.dataset.version=version;
    const download=el('a','','button'); download.href=url+'?download'; download.download=filename;
    download.append(icon('download'),'下载 MP4');
    panel.append(el('h4',label),player);
    if(note)panel.append(note);
    panel.append(download);
  };
  if(sample && flow.phase==='preview') {
    showVideo(sample.file,codexUrl(job.id,sample.file),'样片 · '+sample.recipe.label,'out/'+sample.file);
    if(sample.source?.length) panel.append(el('p',(job.audioRole==='narration'?'旁白 ':job.bookId?'音频 ':'原片 ')+sample.source.map(x=>x.map(t=>t.toFixed(2)).join('–')).join('、')+' 秒','meta'));
  }
  if(job.final) {
    showVideo(job.final,media(job,job.final),flow.phase==='final'?'成片':'已交付成片',job.final);
    if(job.finalSrt) panel.append(link(job,job.finalSrt,'字幕 SRT'));
    if(job.bookMode==='auto')panel.append(button('打开目录','folder-open',async()=>{
      try{await jobApi(job,'folder');}catch(e){panel.append(el('p',e.message,'message'));}
    }));
  }
  return panel;
}

function taskCodexPanel(job) {
  const box=el('section','','task-codex');
  box.setAttribute('aria-label','当前任务 Codex');
  const data=codexDrafts.get(job.id) || {text:'',files:[],media:[],frames:[]};
  codexDrafts.set(job.id,data);
  const top=el('div','','task-codex-top'), heading=el('h4',job.bookId ? '满血 Codex' : 'Codex');
  if(job.autoCut) {
    const stages={start:'排版准备',layout:'排版截图',preview:'约10秒样片',final:'完整成片'};
    heading.textContent+=' · '+(stages[job.autoCut.phase] || job.autoCut.phase);
    heading.title='当前修改版本 '+job.autoCut.version;
  }
  const model=el('span',state.provider.model || '未连接供应商','meta');
  const style=el('div',job.codexStyle ? '参考 · '+job.codexStyle : '','meta task-codex-style');
  top.append(heading,model);
  const log=el('div','','task-codex-log');
  log.setAttribute('role','log'); log.setAttribute('aria-label','Codex 对话');
  const browse=el('div','','task-codex-files');
  const form=el('form','','task-codex-form');
  const input=el('textarea'); input.rows=3; input.maxLength=14000; input.required=true;
  input.value=data.text; input.placeholder=job.bookId ? '例如：讲到购买评论时放大书里的案例，字幕突出关键词，保留原声。' : '描述要怎么剪，或这次要改哪里'; input.setAttribute('aria-label','发给当前任务 Codex');
  const file=el('input'); file.type='file'; file.accept='image/png,image/jpeg,image/webp'; file.multiple=true; file.hidden=true;
  const assetInput=el('input'); assetInput.type='file'; assetInput.accept='.mp4,.mov,.mkv,.m4v,.webm,.png,.jpg,.jpeg,.webp,.wav,.mp3,.m4a,.txt,.md,.srt'; assetInput.multiple=true; assetInput.hidden=true;
  const chips=el('div','','task-codex-chips');
  const effort=el('select'); effort.setAttribute('aria-label','推理程度');
  const levels=[['low','推理 · 低'],['medium','推理 · 中'],['high','推理 · 高'],['xhigh','推理 · 极高']];
  if(state.bookStyleVersion>=2)levels.push(['max','推理 · 最高']);
  effort.append(...levels.map(([id,label])=>new Option(label,id)));
  const preferred=data.effort || job.bookEffort || state.provider.reasoningEffort;
  effort.value=levels.some(([id])=>id===preferred)?preferred:preferred==='max'?'xhigh':'medium';
  effort.onchange=()=>{data.effort=effort.value;};
  const line=el('div','','actions task-codex-actions');
  const status=el('p','','meta'); status.setAttribute('role','status');
  const problem=el('p','','message'); problem.setAttribute('role','alert');
  const attach=button('添加截图','paperclip',()=>file.click(),'icon-only',true);
  const attachMedia=button('添加本地素材','folder-plus',()=>assetInput.click(),'icon-only',true);
  async function captureFrame(player,version) {
    if(!player || player.readyState<2 || !player.videoWidth || player.seeking) {
      problem.textContent='播放器画面尚未加载，请暂停在要修改的位置后再取帧。'; return;
    }
    if(data.files.length>=3){problem.textContent='一次最多添加 3 张图。';return;}
    const seconds=Number(player.currentTime.toFixed(3));
    const canvas=document.createElement('canvas'), ratio=Math.min(1,1280/Math.max(player.videoWidth,player.videoHeight));
    canvas.width=Math.max(1,Math.round(player.videoWidth*ratio));canvas.height=Math.max(1,Math.round(player.videoHeight*ratio));
    try {
      canvas.getContext('2d').drawImage(player,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
      if(!blob)throw new Error('不能读取当前画面。');
      if(dead || attach.disabled || data.files.length>=3)return;
      const snapshot=new File([blob],seconds.toFixed(2)+' 秒 · 当前帧.jpg',{type:'image/jpeg'});
      data.frames.push({snapshot,seconds,version});
      addFiles([snapshot]);
      if(!data.files.includes(snapshot))data.frames.pop();
    } catch(e){problem.textContent=e.message;}
  }
  const capture=button('附上播放器当前帧','scan-line',()=>{
    const players=[...(box.closest('.job-workspace')?.querySelectorAll('.job-detail video') || [])];
    const expected=job.autoCut?.phase==='final'?job.final:job.autoCut?.phase==='preview'?'out/'+job.autoCut.sample?.file:null;
    const player=players.find(p=>p.dataset.version===expected) || players.at(-1);
    return captureFrame(player,player?.dataset.version || (job.status==='done'?job.final:job.preview));
  },'icon-only',true);
  const styles=button('绑定图鉴风格','images',()=>openGallery({jobId:job.id,title:job.title,mode:'codex'}),'icon-only',true);
  const stop=button(job.autoCut?'暂停执行':'停止',job.autoCut?'pause':'square',async ()=>{
    if(pausing)return;
    pausing=true;update();
    try { await jobApi(job,job.autoCut?'codex-pause':'codex-stop'); status.textContent=job.autoCut?'正在暂停…':'正在停止…'; }
    catch(e) { problem.textContent=e.message; }
    finally {pausing=false;update();}
  });
  stop.title=job.autoCut?'暂停当前处理，保留工程后可继续':'停止当前处理';
  const send=button('发送','arrow-up',null,'primary'); send.type='submit';
  line.append(styles,attach,attachMedia,capture,effort,stop,send);
  form.append(input,file,assetInput,chips,line,problem);
  const review=el('div','','actions guided-review');
  const connection=el('div','','task-codex-connection');
  const connectionText=el('p','','meta');
  const connect=button('连接供应商','settings-2',()=>$('settings').click());
  connection.append(connectionText,connect);
  box.append(top,style,log,browse,status,connection,review,form);

  let busy=!!job.autoCut?.pending, sending=false, pausing=false, dead=false, timer, lastLog, lastFiles, fetching=false;
  const localApproval=()=>false;
  const consent=provider=>confirm('允许 Codex 将这轮指令、需要读取的任务文字和必要截图发送给 '+provider.host+' 的 '+provider.model+'？原视频和音轨留在本机。');
  const reviewAction=(label,glyph,action,slot)=>{
    const b=button(label,glyph,async ()=>{
      const provider=state.provider;
      const needsModel=true;
      if(needsModel && !consent(provider))return;
      sending=true;problem.textContent='';update();
      try {
        await jobApi(job,action==='resume'?'codex-resume':'codex-review',{action,slot,version:job.autoCut.version,effort:effort.value,ack:needsModel,providerRevision:provider.revision});
        busy=true; await refresh(true);
      } catch(e) { problem.textContent=e.message; }
      finally { sending=false;update(); }
    },action==='approve'?'primary':'');
    b.dataset.model='true';
    return b;
  };
  if(job.autoCut) {
    const phase=job.autoCut.phase;
    const reference=referenceLayout(job);
    if(job.autoCut.paused || job.autoCut.retry)review.append(reviewAction('继续执行','play','resume'));
    if(phase==='start')review.append(reviewAction(job.autoCut.error?'继续生成排版':'生成排版','panels-top-left','start'));
    if(phase==='layout') {
      if(reference)review.append(reviewAction('确认截图，生成样片','check','confirm-layout'));
      else for(const s of ['A','B','C']) review.append(reviewAction('选 '+s,'check','select',s));
    }
    if(phase==='preview')review.append(reviewAction('确认样片，出成片','check','approve'));
    if(phase!=='start')review.append(reviewAction(reference?'重做参考方案':'换三套','refresh-cw','rechoose'));
    if(job.autoCut.paused)for(const b of [...review.children].slice(1))b.hidden=true;
  }
  review.hidden=!review.children.length;
  if(job.final && job.autoCut?.phase==='final') {
    const enroll=button(job.editorProject?'打开工程':'放入工程','folder-plus',async()=>{
      try{const result=job.editorProject?{id:job.editorProject}:await jobApi(job,'editor-enroll',{confirmed:true});await window.openStudioProject?.(result.id,job.bookId?'book':'code');await refresh(true);}
      catch(e){problem.textContent=e.message;}
    });
    review.append(enroll);review.hidden=false;
  }
  function update() {
    const enabled=!!state.provider.host && state.deepCodex && !jobActive(job) && !job.taskClosedAt;
    const paused=!!job.autoCut?.paused;
    const attachmentOK=enabled && !!state.provider.vision && !busy && !sending && !paused;
    model.textContent=state.provider.model || '未连接供应商';
    connection.hidden=!!state.provider.host && !!state.deepCodex;
    connectionText.textContent=job.bookMode==='auto'
      ? (!state.provider.host?'连接供应商后可用 Codex 对话修改。也可以直接放入工程手动剪辑。':'本机 Codex 暂不可用，可以放入工程手动剪辑。')
      : (!state.provider.host ? '未连接供应商，生成和修改暂不可用。请先在供应商设置中保存 API Key。' : '本机 Codex 引擎未就绪，暂时不能生成或修改。');
    connect.hidden=!!state.provider.host;
    attach.disabled=!attachmentOK;
    capture.hidden=!(job.preview || job.final || job.autoCut?.phase==='preview');
    capture.disabled=!attachmentOK;
    for(const b of browse.querySelectorAll('button'))b.disabled=b.classList.contains('codex-output-frame')?!attachmentOK:busy || sending;
    attachMedia.disabled=!enabled || busy || sending || paused;
    attach.title=attachmentOK?'添加或粘贴截图':'图片输入未启用或任务正在处理';
    styles.disabled=busy || sending || jobActive(job) || paused;
    const enrollOnly=!!job.final && /^(请|帮我)?(把(这版|成片))?(放入|加入|添加到)工程(剪辑)?[。！! ]*$/.test(input.value.trim());
    send.disabled=busy || sending || paused || (!enabled && !enrollOnly && !localApproval()) || !input.value.trim() || jobActive(job) || !!job.taskClosedAt;
    for(const b of review.querySelectorAll('button'))b.disabled=busy || sending || jobActive(job) || !!job.taskClosedAt || b.dataset.model==='true' && !enabled;
    input.readOnly=busy || sending || paused; effort.disabled=busy || sending;
    stop.hidden=!busy;
    stop.disabled=pausing;
  }
  function drawChips() {
    chips.replaceChildren(...[data.files,data.media].flatMap(list=>list.map((asset,index)=>{
      const frame=data.frames.find(f=>f.snapshot===asset);
      const piece=el('span',frame?frame.seconds.toFixed(2)+' 秒 · '+frame.version.split('/').at(-1):asset.name,'pill');
      piece.append(button('移除 '+asset.name,'x',()=>{ if (!sending) { list.splice(index,1); data.frames=data.frames.filter(f=>f.snapshot!==asset); drawChips(); } },'icon-only',true));
      return piece;
    })));
    chips.hidden=!data.files.length && !data.media.length;
    icons();
  }
  function addFiles(files) {
    problem.textContent='';
    if (attach.disabled) return;
    if (files.length+data.files.length>3 || files.some(f=>!f.size || f.size>5000000 || !/^image\/(png|jpeg|webp)$/.test(f.type))) {
      problem.textContent='一次最多 3 张 PNG、JPG、WebP 截图，每张不超过 5 MB。'; return;
    }
    data.files.push(...files); drawChips();
  }
  file.onchange=()=>{addFiles([...file.files]); file.value='';};
  assetInput.onchange=()=>{
    const files=[...assetInput.files]; assetInput.value='';
    if (files.length+data.media.length>8 || files.some(f=>!f.size || f.size>300000000)) {
      problem.textContent='一次最多 8 个本地素材，每个不超过 300 MB。'; return;
    }
    problem.textContent=''; data.media.push(...files); drawChips();
  };
  input.oninput=()=>{data.text=input.value;update();};
  input.onpaste=e=>{
    const files=[...(e.clipboardData?.files || [])];
    if(files.length && !attach.disabled){ e.preventDefault();addFiles(files); }
  };
  const encode=asset=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',',2)[1]);
    reader.onerror=()=>reject(new Error('无法读取截图。'));
    reader.readAsDataURL(asset);
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    if(send.disabled)return;
    const provider=state.provider;
    const enrollment=/^(请|帮我)?(把(这版|成片))?(放入|加入|添加到)工程(剪辑)?[。！! ]*$/.test(data.text.trim());
    const approval=enrollment || localApproval();
    if(!approval && !consent(provider))return;
    sending=true; problem.textContent=''; update();
    try {
      const assets=[];
      for(const f of data.media){
        status.textContent='正在上传本地素材 '+(assets.length+1)+' / '+data.media.length;
        assets.push(await jobApi(job,'codex-upload',f));
      }
      const frames=data.frames.filter(f=>f.version && data.files.includes(f.snapshot)).map(f=>({image:data.files.indexOf(f.snapshot)+1,seconds:f.seconds,version:f.version}));
      await jobApi(job,'codex-start',{prompt:data.text,version:job.autoCut?.version,effort:effort.value,images:await Promise.all(data.files.map(encode)),frames,assets,ack:!approval,providerRevision:provider.revision});
      busy=true; data.text=input.value=''; data.files.length=0; data.media.length=0; data.frames.length=0; drawChips(); await load();
    } catch(e) { problem.textContent=e.message; }
    finally { sending=false; update(); }
  };
  function drawFiles(files) {
    if(job.autoCut) { browse.hidden=true; return; }
    const key=JSON.stringify(files);
    if(key===lastFiles)return;
    lastFiles=key;
    browse.replaceChildren();
    for(const name of files.slice(0,100)){
      const item=el('div','','task-codex-file'), url=codexUrl(job.id,name);
      const ext=name.split('.').pop().toLowerCase();
      const link=el('a',name,'task-codex-download'); link.href=url+'?download'; link.download=name;
      if(['mp4','jpg','png','webp'].includes(ext)) {
        const toggle=el('details'), label=el('summary',name), view=el(ext==='mp4'?'video':'img');
        if(ext==='mp4'){view.controls=true;view.playsInline=true;view.preload='none';}
        else view.alt=name;
        toggle.append(label,view);
        toggle.ontoggle=()=>{if(toggle.open && !view.hasAttribute('src'))view.src=url; else if(!toggle.open && ext==='mp4')view.pause();};
        const download=el('a','','button icon-only'); download.href=link.href; download.download=name;
        download.title='下载 '+name; download.setAttribute('aria-label',download.title); download.append(icon('download'));
        item.append(toggle,download);
        if(ext==='mp4'){
          const snap=button('附上 '+name+' 当前帧','scan-line',()=>captureFrame(view,'out/'+name),'icon-only',true);
          snap.classList.add('codex-output-frame');
          snap.disabled=attach.disabled;
          item.append(snap);
        }
      } else item.append(link);
      if(/^final(?:-[^.]+)?[.]mp4$/i.test(name)){
        const publish=button('收录成片','check',async ()=>{
          if(!confirm('确认已查看这版，把它收录到历史成片？旧片保留。'))return;
          publish.disabled=true; problem.textContent='';
          try{await jobApi(job,'codex-publish',{file:name,confirmed:true});await refresh(true);}
          catch(e){problem.textContent=e.message;}
          finally{publish.disabled=false;}
        });
        item.append(publish);
      }
      browse.append(item);
    }
    browse.hidden=!files.length;
    icons();
  }
  async function load() {
    if(dead || fetching || !box.isConnected)return;
    fetching=true;
    try {
      const info=await api('/api/jobs/'+job.id+'/codex');
      if(dead)return;
      busy=info.busy;
      status.textContent=[info.status,busy && info.events.at(-1)].filter(Boolean).join(' · ');
      const key=JSON.stringify(info.messages);
      if(key!==lastLog){
        lastLog=key;
        const nearEnd=log.scrollHeight-log.clientHeight-log.scrollTop<36;
        log.replaceChildren(...info.messages.map(m=>{
          const turn=el('div','','task-codex-message');turn.dataset.role=m.role;
          turn.append(el('strong',m.role==='user'?'你':m.role==='reply'?'Codex':'状态','meta'),el('p',m.text));return turn;
        }));
        if(nearEnd)log.scrollTop=log.scrollHeight;
      }
      drawFiles(info.files);
      if(job.autoCut)processStills(job,info.processStills || [],box.closest('.job-workspace')?.querySelector('.guided-results'));
      update();
    } catch(e) { if(!dead)status.textContent=e.message; }
    finally { fetching=false; }
  }
  // Do not poll dozens of offscreen Codex sessions for every batch.
  let observer=null;
  box.dispose=()=>{dead=true;clearInterval(timer);observer?.disconnect();};
  box.hasUnsavedChanges=()=>!!(data.text.trim() || data.files.length || data.media.length);
  update();drawChips();
  if(job.batchId && 'IntersectionObserver' in window){
    observer=new IntersectionObserver(entries=>{
      clearInterval(timer);
      if(!dead && entries.at(-1)?.isIntersecting){load();timer=setInterval(load,1800);}
    },{rootMargin:'450px'});
    observer.observe(box);
  }else{setTimeout(load,0);timer=setInterval(load,1800);}
  return box;
}
