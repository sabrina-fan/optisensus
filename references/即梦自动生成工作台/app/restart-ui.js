let restartSourceId=null,restartRequestKey=null;
function askRestart(){
 if(!current)return;if(uploading){toast('文件正在上传，请完成后再重新生成');return}
 restartSourceId=current.id;
 restartRequestKey=crypto.randomUUID();
 $('restartTaskName').textContent='在当前任务“'+current.name+'”中制作新一条视频？';
 $('restartDraftNote').textContent='保留页面上的分段时长、镜头顺序、区域、拍摄方式及服装设置，从第一段重新生成。分段内修改也会一并带入，无需另存。只有整篇文案或总时长设置改变时才重新拆段，并尽量沿用对应分镜；人物与音色保留。';
 $('restartModal').classList.remove('hidden');$('confirmRestart').focus();
}
function cancelRestart(){restartSourceId=null;restartRequestKey=null;$('restartModal').classList.add('hidden')}
async function confirmRestart(){await act(async()=>{
 const id=restartSourceId;if(!id||id!==current?.id)throw Error('任务已切换，请重新选择要放弃的任务');
 if(uploading)throw Error('请等待上传完成');
 $('confirmRestart').disabled=true;identitySwitching=true;identityVersion++;
 try{
  const body=unifiedPayload();
  current=await api('/api/task/restart',{...body,id,confirmed:true,mode:'reuse',request_key:restartRequestKey});dirty=false;
  cancelRestart();render(false);await refresh();
  toast('正在当前任务准备新一轮；上一轮归入历史，不新增任务、不自动生成或扣费');
 }finally{$('confirmRestart').disabled=false;identitySwitching=false;}
})}
function renderRestart(){
 if(!current||!$('restartTask'))return;
 const r=current.restart_request,pending=['stopping','copying'].includes(r?.status);
 $('restartTask').textContent=pending?'正在准备新一轮……':'在当前任务重新制作';
 $('restartTask').disabled=uploading||pending||['transcribing','calibrating','assembling'].includes(current.status);
 if($('reuseTop'))$('reuseTop').disabled=$('restartTask').disabled;
 $('restartInfo').textContent=r?.message||'下一条视频可以覆盖当前制作进度；上一轮归入历史。只有点击“新建口播任务”才会新增任务。';
 $('restartInfo').classList.toggle('danger',r?.status==='failed');
 if(pending||current.status==='abandoned'){
  $('start').classList.add('hidden');$('resume').classList.add('hidden');
  $('resumeInfo').textContent=pending?'正在停止后续操作，等待原任务安全退出并保存历史；已提交即梦的生成仍可能完成和扣费。':'本次已放弃。可在当前任务重新制作，或打开之前复制的任务。';
 }
 if($('legacyRestart')){$('legacyRestart').classList.toggle('hidden',!(r?.status==='complete'&&r.mode!=='reuse'&&r.new_task_id!==current.id));}
 renderRoundHistory();
}
function renderRoundHistory(){
 const box=$('roundHistory'),list=$('roundHistoryList');if(!box||!list)return;
 const history=current.round_history||[];box.classList.toggle('hidden',!history.length);
 $('roundHistoryTitle').textContent='历史视频与记录（'+history.length+'轮）';
 const html=[...history].reverse().map((r,i)=>{
  const link=(file,label)=>'<a download href="'+esc(media(r.folder+'/'+file))+'">'+esc(label)+'</a>';
  return '<div style="padding:12px 0;border-bottom:1px solid #ddd"><strong>第'+(history.length-i)+'轮 · '+esc(r.name)+'</strong><p class="note">'+esc(r.archived_at)+' · 积分预留 '+esc(r.spent)+' · '+esc(labels[r.status]||r.status)+'</p><p>'+(r.output?link(r.output,'下载完整视频')+' · ':'')+link('task.json','下载文案与生成记录')+'</p><p>'+r.segments.filter(s=>s.file).map(s=>link(s.file,'第'+s.index+'段')).join(' · ')+'</p></div>';
 }).join('');
 if(list.innerHTML!==html)list.innerHTML=html;
}
async function openRestartTask(){await act(async()=>{
 const id=current?.restart_request?.new_task_id;if(!id)return;
 if(dirty&&!confirm('当前页面有未保存修改，仍要打开重新生成任务吗？'))return;
 identitySwitching=true;identityVersion++;
 try{current=await api('/api/task?id='+id);dirty=false;render();await refresh();toast('已打开重新生成任务，请确认预算和授权后点击“开始自动生成”');}
 finally{identitySwitching=false;}
})}
