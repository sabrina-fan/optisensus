function transcriptTime(seconds){seconds=Math.floor(seconds);return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')}
async function restoreScriptPunctuation(){await act(async()=>{
 if(uploading)throw Error('请等待上传完成');
 const result=await api('/api/punctuation-preview',{id:current.id,script:$('script').value});
 if(result.changed){$('script').value=result.text;dirty=true;toast('已辅助补标点，未改字词。请核对后点击保存全部修改。')}
 else toast(result.note||'现有标点已保留；没有可靠断句的位置请手动补充。');
})}
function renderTranscription(){
 $('transcribeModel').value=current.transcribe_model||'medium';
 $('transcribeKeywords').value=current.transcribe_keywords||'';
 const panel=$('transcribeReview'),r=current.transcription;
 if(!r||!current.assets.benchmark){panel.innerHTML='';return}
 panel.innerHTML='<details><summary>回听校对 · '+r.review_count+'句建议重点检查</summary><p class="note">'+esc(r.note)+'下方为本次识别原稿，修改台词请使用“人物实际说出的台词”文本框。</p><video id="transcribePlayer" controls preload="metadata" style="max-width:100%;max-height:230px" src="'+media(current.assets.benchmark)+'"></video>'+(r.previous_script_backup?'<p class="note"><a download href="'+media(r.previous_script_backup)+'">下载重新识别前的文案备份</a></p>':'')+(r.segments||[]).map((s,i)=>'<div style="margin:10px 0;padding:10px;border-radius:8px;background:'+(s.needs_review?'#fff3e7':'#f5f6f8')+'"><button type="button" class="mini" onclick="listenTranscript('+i+')">回听 '+transcriptTime(s.start)+'—'+transcriptTime(s.end)+'</button>'+(s.needs_review?'<small class="danger"> 建议核对：'+esc(s.reasons.join('；'))+'</small>':'')+'<p style="margin:6px 0">'+esc(s.text)+'</p>'+(s.uncertain_words?.length?'<small>重点回听词语：'+esc(s.uncertain_words.join('、'))+'</small>':'')+'</div>').join('')+'</details>';
}
async function listenTranscript(index){
 const row=current?.transcription?.segments?.[index],player=$('transcribePlayer');
 if(!row||!player)return;
 try{player.currentTime=Math.max(0,row.start-.15);player.ontimeupdate=()=>{if(player.currentTime>=row.end+.2){player.pause();player.ontimeupdate=null}};await player.play()}
 catch(e){toast('暂时无法回听，请使用视频播放控件重试')}
}

const transcriptionContacts=new Map();
function noteTranscriptionContact(id){transcriptionContacts.set(id,Date.now()/1000)}
function progressDuration(seconds){seconds=Math.max(0,Math.floor(seconds));return seconds<60?seconds+'秒':Math.floor(seconds/60)+'分'+(seconds%60)+'秒'}
function renderTranscribeProgress(){
 const box=$('transcribeProgress');if(!box||typeof current==='undefined'||!current){if(box)box.innerHTML='';return}
 const p=current.transcribe_progress,active=current.status==='transcribing';
 if(!p){box.innerHTML=active?'<div class="transcription-progress">正在等待识别进度……</div>':'';return}
 const failed=p.stage==='failed'||(!active&&p.stage!=='complete'),complete=p.stage==='complete'&&!active;
 const now=Date.now()/1000,ended=active?now:p.updated_at,elapsed=progressDuration(ended-p.started_at),stageElapsed=progressDuration(ended-p.stage_started_at);
 const since=Math.max(0,now-(p.advanced_at||p.updated_at));
 const contact=transcriptionContacts.get(current.id),stale=active&&(!contact||now-contact>15);
 const steps=[['extracting','提取音轨'],['loading','加载模型'],['decoding','识别文字'],['saving','保存文案']];
 const index=complete?4:steps.findIndex(s=>s[0]===p.stage);
 const percent=typeof p.percent==='number'?Math.max(0,Math.min(complete?100:99,p.percent)):null;
 let detail='';
 if(p.total_seconds>0)detail='<div class="transcription-metrics">已识别音频：<strong>'+transcriptTime(p.processed_seconds||0)+' / '+transcriptTime(p.total_seconds)+'</strong></div>';
 let health='';
 if(active){
  health=stale?'<div class="danger">超过15秒未收到工作台回应，请检查本地服务是否仍在运行；当前结果尚未确认。</div>':'<div class="transcription-health">工作台连接正常 · 最近回应 '+progressDuration(now-contact)+'前</div>';
  if(!stale&&p.stage==='decoding')health+='<div class="note">最近一次识别推进：'+progressDuration(since)+'前。'+(since>=90?'本轮较长时间未产出新结果，可能仍在计算；若持续不变，请检查任务记录。':'模型每完成一轮计算才更新百分比，计算期间进度可能暂时不变。')+'</div>';
 }
 const heading=complete?'文案识别完成':failed?'文案识别已暂停或失败':p.stage==='decoding'?'文字识别进度':'文案识别进行中';
 box.innerHTML='<div class="transcription-progress '+(failed?'transcription-failed':'')+'"><div class="transcription-head"><strong>'+(active?'<span class="transcription-dot"></span>':'')+heading+'</strong><b>'+(percent===null?(active?'处理中':''):percent+'%')+'</b></div><div class="transcription-steps">'+steps.map((s,i)=>'<span class="'+(index>i?'done':index===i?'current':'')+'">'+(index>i?'✓ ':i+1+' ')+s[1]+'</span>').join('')+'</div><div class="transcription-track" role="progressbar" aria-label="文案识别进度" aria-valuemin="0" aria-valuemax="100"'+(percent!==null?' aria-valuenow="'+percent+'"':'')+'><div class="'+(percent===null&&active?'indeterminate':'')+'" style="width:'+(percent===null?(active?35:0):percent)+'%"></div></div><div>'+esc(p.message)+'</div>'+detail+'<div class="transcription-metrics">累计用时：<strong>'+elapsed+'</strong>'+(active?' · 本阶段：'+stageElapsed:'')+'</div>'+health+'</div>';
}
setInterval(()=>{if(typeof current!=='undefined'&&current?.status==='transcribing')renderTranscribeProgress()},1000);
