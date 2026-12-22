'use strict';
(()=>{
let page,current,selected=null,frame=0,dirty=false,ready=false,picking=false,poll=null,loading=0,change=0,saving=false,importing=false,previewWatch=null,scrubbing=false,seekSerial=0,elements=[],elementSignature='',materialDragging=false;
const $e=id=>document.getElementById(id);
const make=(tag,text,cls)=>el(tag,text,cls);
const url=(id,kind,name)=>'/editor-media/'+id+'/'+kind+'/'+name.split('/').map(encodeURIComponent).join('/');
const notice=s=>{
 $e('editor-message').textContent=current?s:'';
 const status=$e('editor-list-notice');status.textContent=current?'':s;status.hidden=!status.textContent;
};
const command=data=>{if(ready)$e('editor-frame').contentWindow.postMessage({cyEditor:true,...data},'*');};
let rangeRequest=0,rangePending=null,rangeScanning=false;
function elementRange(item){return new Promise((resolve,reject)=>{if(!ready)return reject(Error('预览尚未连接，请稍后再拖入。'));const request=++rangeRequest,timer=setTimeout(()=>{if(rangePending?.request===request){rangePending=null;reject(Error('匹配元素时段超时，请重新连接预览后重试。'));}},60000);rangePending={request,resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}};command({resolveRange:{node:item.node,instance:item.instance??0,atFrame:frame,request}});});}
function seek(value){if(!current||rangePending)return;frame=Math.max(0,Math.min(current.frames-1,Math.round(value)));seekSerial++;command({seek:frame,serial:seekSerial,play:false});page.dataset.playing='';time();props();}
function config(){if(!current)return;const assets=new Map(current.assets.map(a=>[a.id,a]));command({config:{...current,frame,picking,soundUrl:current.sound?.file?current.previewOrigin+url(current.id,'cache',current.sound.file):null,base:current.previewOrigin+'/editor-media/'+current.id+'/public',edits:current.edits.map(e=>({...e,kind:assets.get(e.asset)?.kind,url:current.previewOrigin+url(current.id,'assets',e.asset)}))}});}
function edit(){return current?.edits.find(e=>e.node===selected?.node&&(e.instance??0)===(selected?.instance??0)&&frame>=e.from&&frame<e.to);}
let savedEdits='',mixing=false;
const soundSettings=s=>s?{profile:s.profile,...(state.bookSoundSearch===true?{file:s.file}:{}),muted:[...s.muted].sort((a,b)=>a-b)}:undefined;
const editSnapshot=({edits,sound})=>JSON.stringify({edits,sound:soundSettings(sound)});
function updateDirty(){dirty=editSnapshot(current)!==savedEdits;$e('editor-save').disabled=!dirty||mixing||saving;}
function cueCaption(c){
 const title=[c.label,c.name].filter(Boolean).join(' · ');
 return [frameTime(c.frame),title,c.reason,c.candidates>0?c.candidates+' 个候选':'',c.online?'命中开放库':''].filter(Boolean).join('  /  ');
}
function soundDetail(s,shot,muted){
 const box=$e('editor-sound-detail');box.replaceChildren();
 box.hidden=!shot||!s?.cues?.length||s.profile==='off';if(box.hidden)return;
 const entries=s.cues.filter(c=>c.frame>=shot.from&&c.frame<shot.to);
 if(muted||!entries.length){box.textContent=muted?'当前镜头的动作音效已关闭。':'本镜保留口播和配乐。';return;}
 for(const cue of entries){
  const item=make('button','','editor-sound-detail');item.type='button';
  item.append(make('time',frameTime(cue.frame)),make('strong',[cue.label,cue.name].filter(Boolean).join(' · ')));
  if(cue.reason)item.append(make('span',cue.reason,'editor-sound-reason'));
  if(cue.candidates>0)item.append(make('span',cue.candidates+' 个候选'+(cue.online?' · 命中开放库':''),'editor-sound-source'));
  item.title='定位到 '+cueCaption(cue);item.onclick=()=>seek(cue.frame);box.append(item);
 }
}
function soundControls(){
 const panel=$e('editor-sound'),s=current?.sound,shot=sceneAt();
 panel.hidden=!s||!scenes();if(panel.hidden){$e('editor-sound-detail').hidden=true;return;}
 const profile=$e('editor-sound-profile'),toggle=$e('editor-sound-shot'),reset=$e('editor-sound-reset');
 const off=s.profile==='off',muted=s.muted.includes(shot?.from),active=s.active.includes(shot?.from),busy=mixing||saving||current.exportStatus?.busy;
 profile.querySelector('[value=natural]').textContent=state.bookSoundSearch===true?'自动匹配':'自然';
 profile.value=s.profile;profile.disabled=!!busy;
 soundDetail(s,shot,muted);
 toggle.disabled=!!busy||off||!shot||(!muted&&!active);
 toggle.textContent=off?'全片音效已关':muted?'恢复本镜音效':active?'关闭本镜音效':'本镜无音效';
 toggle.title='仅调整当前镜头的动作音效，保留口播和配乐';
 reset.disabled=!!busy||(s.profile==='original'&&!s.muted.length);
 $e('editor-sound-count').textContent=mixing?'混音中…':s.muted.length?'已关闭 '+s.muted.length+' 镜音效':'';
}
async function previewSound(profile,muted,shot=null){
 const target=current;
 if(!target?.sound||mixing||saving||target.exportStatus?.busy||importing||rangePending){soundControls();return;}
 pauseAll();mixing=true;soundControls();updateDirty();$e('editor-export').disabled=true;
 notice('正在准备试听，口播和配乐保留…');
 try{
  const sound=await api('/api/editor/projects/'+target.id+'/sound',{revision:target.revision,profile,muted:profile==='off'?[]:muted});
  if(current!==target)return;
  target.sound=sound;
  if(shot&&sceneAt()===shot)seek(shot.from);
  mark();
  const label=shot?(sound.muted.includes(shot.from)?'已关闭本镜音效':'已恢复本镜音效'):
    ({original:'原版音效',natural:state.bookSoundSearch===true?'已自动匹配音效':'自然音效',soft:'轻柔音效',off:'已关闭全片音效'})[profile];
  notice(label+' · 可播放试听'+(dirty?'，保存后生效':''));
 }catch(e){if(current===target)notice('音效未更改：'+e.message);}
 finally{if(current===target){mixing=false;updateDirty();soundControls();$e('editor-export').disabled=!!target.exportStatus?.busy;}}
}
function toggleShotSound(){
 const shot=sceneAt(),s=current?.sound;if(!shot||!s||s.profile==='off')return;
 const muted=new Set(s.muted);
 if(muted.has(shot.from))muted.delete(shot.from);else muted.add(shot.from);
 previewSound(s.profile,[...muted].sort((a,b)=>a-b),shot);
}
function mark(){markRows();change++;updateDirty();config();tracks();}
function restoreEdit(e){
 const i=current?.edits.indexOf(e)??-1;if(i<0)return;
 if(importing||rangePending||document.querySelector('.editor-trim-dialog'))return notice('请先完成当前操作。');
 const shot=scenes()?.find(s=>s.from<e.to&&s.to>e.from);
 if(shot&&(e.from<shot.from||e.to>shot.to)&&!confirm('这处旧修改跨越了多个镜头，确定要一起还原吗？'))return;
 if(shot)seek(frame>=e.from&&frame<e.to?frame:e.from);
 current.edits.splice(i,1);mark();props();
 const label=shot?'已取消替换，已还原'+(e.from<shot.from||e.to>shot.to?'原画面':'镜头 '+String(scenes().indexOf(shot)+1).padStart(2,'0')):'已还原所选元素';
 notice(label+(dirty?' · 尚未保存':''));
}
function refreshRestoreAction(){
 const btn=$e('editor-cancel-replacement'),e=scenes()&&edit();
 if(btn.hidden===!e&&btn._targetEdit===e)return;
 btn._targetEdit=e;btn.hidden=!e;
 btn.title=e?'取消替换：'+selected.label+' · '+(current.assets.find(a=>a.id===e.asset)?.name||'原画面'):'';
}
function selectElement(item){selected=item;props();command({highlight:item});}
function chooseSource(project,asset,item,from,to,previous){return new Promise(resolve=>{
 const fps=project.fps,length=to-from,src=url(project.id,'assets',asset.id),sec=f=>(f/fps).toFixed(2)+' s';
 const dlg=make('dialog','','editor-trim-dialog'),title=make('h2','选择替换片段'),sub=make('p',asset.name+' → '+item.label,'editor-trim-name');
 title.id='editor-trim-title';dlg.setAttribute('aria-labelledby',title.id);
 const video=make('video'),thumbVideo=make('video'),strip=make('div','','editor-trim-strip'),film=make('div','','editor-trim-film'),win=make('div','','editor-trim-window');
 for(const v of [video,thumbVideo]){v.muted=true;v.playsInline=true;v.preload='auto';}video.className='editor-trim-video';
 strip.tabIndex=0;strip.setAttribute('role','slider');strip.setAttribute('aria-label','素材片段起点');strip.setAttribute('aria-valuemin','0');strip.append(film,win);
 const info=make('output','正在读取视频…','editor-trim-info'),fields=make('div','','editor-trim-fields'),startLabel=make('label','入点（秒）'),start=make('input'),end=make('span'),modeLabel=make('label','短素材处理'),mode=make('select');
 start.type='number';start.min=0;start.step='any';start.id='editor-trim-in';startLabel.append(start);mode.append(new Option('循环播放','loop'),new Option('末帧停留','hold'));mode.value=previous?.endMode==='hold'?'hold':'loop';modeLabel.append(mode);modeLabel.hidden=true;fields.append(startLabel,end,modeLabel);
 const actions=make('div','','editor-trim-actions'),play=button('预览选段','play',()=>togglePlay()),cancel=button('取消','x',()=>finish(null)),ok=button('确认替换','check',()=>{if(!ok.disabled)finish({sourceIn:pos,sourceFrames:total,endMode:mode.value});},'primary');ok.id='editor-trim-confirm';start.disabled=play.disabled=ok.disabled=true;actions.append(play,cancel,ok);
 dlg.append(title,sub,video,strip,info,fields,actions);document.body.append(dlg);
 let total=0,pos=0,span=0,grab=null,closed=false,playing=false,tickId=0,startedAt=0,thumbTimer=0,playGeneration=0;
 function halt(){playGeneration++;playing=false;cancelAnimationFrame(tickId);video.pause();play.lastChild.textContent='预览选段';}
 function finish(value){if(closed)return;closed=true;halt();clearTimeout(timer);clearTimeout(thumbTimer);for(const v of [video,thumbVideo]){v.onloadedmetadata=v.onloadeddata=v.onseeked=v.onerror=null;v.pause();v.removeAttribute('src');v.load();}dlg.close();dlg.remove();resolve(value);}
 function fail(){if(closed)return;clearTimeout(timer);halt();total=0;start.disabled=play.disabled=ok.disabled=true;info.textContent='无法读取这段视频，请取消后尝试可播放的 MP4。';}
 function choose(value){if(!total)return;halt();pos=Math.min(total-span,Math.max(0,Math.round(value)));video.currentTime=pos/fps;start.value=String(+(pos/fps).toFixed(6));end.textContent='出点 '+sec(pos+span);win.style.left=(100*pos/total)+'%';win.style.width=(100*span/total)+'%';strip.setAttribute('aria-valuenow',String(pos));strip.setAttribute('aria-valuetext',sec(pos)+' 至 '+sec(pos+span));}
 async function togglePlay(){if(playing){halt();return;}if(!total)return;video.currentTime=pos/fps;playing=true;play.lastChild.textContent='停止预览';const generation=++playGeneration;try{await video.play();if(!playing||generation!==playGeneration)return;startedAt=performance.now();const tick=()=>{if(!playing||closed||generation!==playGeneration)return;const elapsed=(performance.now()-startedAt)/1000;if(elapsed>=length/fps){halt();return;}if(video.ended){if(mode.value==='loop'){video.currentTime=pos/fps;video.play().catch(()=>{if(generation===playGeneration)halt();});}else if(video.currentTime>(total-1)/fps){video.currentTime=(total-1)/fps;}}else if(span===length&&video.currentTime>=(pos+span)/fps){video.pause();video.currentTime=(pos+span-1)/fps;}tickId=requestAnimationFrame(tick);};tick();}catch{if(generation===playGeneration){halt();info.textContent='本机无法播放这段素材。';}}}
 function thumbnails(){let i=0;const count=8,draw=()=>{if(closed||i===count)return;const at=(i+.5)*Math.min(video.duration,total/fps)/count;thumbVideo.onseeked=()=>{if(closed)return;const c=make('canvas');c.width=112;c.height=54;const ctx=c.getContext('2d'),scale=Math.max(c.width/thumbVideo.videoWidth,c.height/thumbVideo.videoHeight);if(ctx&&Number.isFinite(scale))ctx.drawImage(thumbVideo,(c.width-thumbVideo.videoWidth*scale)/2,(c.height-thumbVideo.videoHeight*scale)/2,thumbVideo.videoWidth*scale,thumbVideo.videoHeight*scale);film.append(c);i++;if(i<count)thumbTimer=setTimeout(draw,0);};thumbVideo.currentTime=at;};thumbVideo.onloadeddata=draw;thumbVideo.src=src;}
 const timer=setTimeout(fail,20000);video.onerror=fail;video.onloadeddata=()=>{if(closed||total)return;const duration=asset.durationSeconds??video.duration;if(!Number.isFinite(duration)||duration<=0)return fail();clearTimeout(timer);total=Math.max(1,Math.ceil(duration*fps-1e-6));span=Math.min(total,length);strip.setAttribute('aria-valuemax',String(total-span));start.max=String((total-span)/fps);info.textContent='素材 '+sec(total)+'　·　元素 '+sec(length);modeLabel.hidden=total>=length;start.disabled=total===span;play.disabled=ok.disabled=false;choose(previous?.sourceIn||0);thumbnails();};
 function at(e){const rect=strip.getBoundingClientRect();return (e.clientX-rect.left)/rect.width*total;}
 strip.onpointerdown=e=>{if(!total||e.button!==0)return;const f=at(e);grab=f>=pos&&f<pos+span?f-pos:span/2;strip.focus();strip.setPointerCapture(e.pointerId);choose(f-grab);};strip.onpointermove=e=>{if(grab!==null&&strip.hasPointerCapture(e.pointerId))choose(at(e)-grab);};strip.onlostpointercapture=()=>{grab=null;};strip.onpointerup=e=>{if(strip.hasPointerCapture(e.pointerId))strip.releasePointerCapture(e.pointerId);};
 strip.onkeydown=e=>{const step=e.shiftKey?Math.round(fps):1,values={ArrowLeft:pos-step,ArrowRight:pos+step,Home:0,End:total-span};if(Object.hasOwn(values,e.key)){e.preventDefault();choose(values[e.key]);}};start.onchange=()=>choose(start.valueAsNumber*fps||0);mode.onchange=()=>choose(pos);
 dlg.oncancel=e=>{e.preventDefault();finish(null);};dlg.onclose=()=>finish(null);dlg.showModal();icons();video.src=src;
});}
async function dropMaterial(item,asset){
 const media=current?.assets.find(a=>a.id===asset);if(!media||document.querySelector('.editor-trim-dialog'))return;
 if(rangePending)return notice('正在匹配元素时段，请稍候。');const target=current;
 pauseAll();const shot=item.shot||sceneAt();if(!shot)notice('正在匹配该元素的完整出场时段…');
 try{const {from,to}=shot||await elementRange(item);if(current!==target)return;
 const matches=current.edits.filter(e=>e.node===item.node&&(e.instance??0)===(item.instance??0)&&e.from<to&&e.to>from),old=matches[0];
 if(shot&&matches.some(e=>e.from<from||e.to>to))throw Error('这处已有跨镜头修改，请在画面调整中还原后再替换。');
 const timing=media.kind==='video'?await chooseSource(target,media,item,from,to,old?.asset===asset?old:null):{};
 if(current!==target)return;if(!timing){notice('已取消，元素未修改。');return;}
 current.edits=current.edits.filter(e=>!matches.includes(e));current.edits.push({node:item.node,instance:item.instance??0,from,to,asset,x:old?.x??50,y:old?.y??50,hidden:false,...timing});
 selected=item;mark();props();notice((shot?'已替换 '+item.label:'已替换该元素')+' · '+(from/current.fps).toFixed(2)+'–'+(to/current.fps).toFixed(2)+' s');
 }catch(e){notice(e.message);}
}
function elementTracks(){
 const box=$e('editor-element-tracks');if(!box||!current)return;box.hidden=!!scenes();if(scenes())return;box.replaceChildren();
 elementSignature=JSON.stringify(elements.map(({node,instance,tag,label})=>[node,instance,tag,label]));
 const heading=make('div','当前画面可替换元素 · '+(frame/current.fps).toFixed(2)+' s','editor-elements-heading');box.append(heading);
 if(!elements.length){box.append(make('p','当前画面暂无可替换元素','editor-empty'));return;}
 for(const [index,item] of elements.entries()){
  const row=make('div','','editor-element-row'),label=make('span',({svg:'插画',img:'图片',video:'视频',div:'文字 / 画面'})[item.tag]||'元素','editor-track-label'),target=make('button','','editor-element-target');
  const replacement=current.edits.find(e=>e.node===item.node&&(e.instance??0)===(item.instance??0)&&frame>=e.from&&frame<e.to),asset=current.assets.find(a=>a.id===replacement?.asset);
  target.type='button';target.dataset.node=item.node;target.dataset.instance=item.instance;target.title=item.label+' · '+item.node+' #'+(item.instance+1);
  if(asset||item.thumbnail){const thumb=make(asset?.kind==='video'?'video':'img');thumb.className='editor-element-thumb';thumb.src=asset?url(current.id,'assets',asset.id):item.thumbnail;thumb.draggable=false;if(asset?.kind==='video'){thumb.muted=true;thumb.preload='metadata';}else thumb.alt='';target.append(thumb);}
  target.append(make('span',String(index+1).padStart(2,'0')+' · '+item.label+(asset?' → '+asset.name:'')));target.classList.toggle('is-replaced',!!asset);
  target.onclick=()=>selectElement(item);target.ondragover=e=>{if(!e.dataTransfer.types.includes('application/x-cy-material'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';target.classList.add('drop-target');};target.ondragleave=()=>target.classList.remove('drop-target');target.ondrop=e=>{e.preventDefault();e.stopPropagation();target.classList.remove('drop-target');dropMaterial(item,e.dataTransfer.getData('application/x-cy-material'));};row.append(label,target);box.append(row);
 }
}
async function save(){
 if(mixing)throw Error('音效正在准备，请稍候。');
 if(!current||!dirty)return;if(saving)throw Error('正在保存，请稍候。');
 const target=current,version=change,body={revision:target.revision,edits:structuredClone(target.edits),sound:soundSettings(target.sound)};
 saving=true;soundControls();updateDirty();
 try{
  const result=await api('/api/editor/projects/'+target.id+'/save',body);
  target.revision=result.revision;
  if(current===target){savedEdits=editSnapshot(body);if(change===version)notice('已保存');else if(editSnapshot(target)!==savedEdits)notice('仍有修改尚未保存');}
 }finally{saving=false;if(current===target){updateDirty();soundControls();}}
}
function props(){
 const box=$e('editor-properties');box.replaceChildren();if(!selected){box.append(make('p','未选中元素','meta'));return;}
 const e=edit();box.append(make('strong',selected.label||({svg:'插画',img:'图片',div:'画面元素'})[selected.tag]||'画面元素'));
 if(e){const times=make('div','','editor-fields');
 for(const [key,label,value] of [['from','开始（秒）',e.from/current.fps],['to','结束（秒）',e.to/current.fps]]){const l=make('label',label),input=make('input');input.type='number';input.step=1/current.fps;input.min=key==='from'?0:1/current.fps;input.max=current.frames/current.fps;input.value=value.toFixed(2);input.id='editor-'+key;input.readOnly=!!selected.shot;l.append(input);times.append(l);input.onchange=()=>{const value=Math.round(Number(input.value)*current.fps);if(!Number.isFinite(value)||value<0||value>current.frames||(key==='from'?value>=e.to:value<=e.from)){input.value=(e[key]/current.fps).toFixed(2);return notice('结束时间应晚于开始时间，且不能超出工程时长。');}e[key]=value;mark();};}box.append(times);}
 const replacement=make('div','','editor-replacement-panel'),replacementLabel=make('label','替换素材');replacementLabel.htmlFor='editor-replacement';
 const selector=make('select');selector.id='editor-replacement';selector.setAttribute('aria-label','替换素材');selector.append(new Option(current.assets.length?'选择要换进去的素材':'暂无已上传素材',''),...current.assets.map(a=>new Option(a.name,a.id)));selector.value=e?.asset||'';
 const importButton=button('上传图片 / 视频','upload',()=>$e('editor-files').click());importButton.id='editor-replacement-upload';replacement.append(replacementLabel,selector,importButton);box.append(replacement);
 const apply=button(selected.shot?'替换当前镜头':'替换所选元素','replace',()=>{if(!selector.value)return notice('请先选择素材。');dropMaterial(selected,selector.value);});apply.id='editor-apply-replacement';apply.disabled=!selector.value;selector.onchange=()=>{apply.disabled=!selector.value;};box.append(apply);
 if(e){for(const [key,label] of [['x','横向焦点'],['y','纵向焦点']]){const l=make('label',label),range=make('input');range.type='range';range.min=0;range.max=100;range.value=e[key];range.setAttribute('aria-label',label);range.oninput=()=>{e[key]=Number(range.value);mark();};l.append(range);box.append(l);}box.append(button(selected.shot?'还原原镜头':'还原所选元素','undo-2',()=>restoreEdit(e)));}
 icons();
}
function tracks(){
 if(!current)return;const timeline=$e('editor-timeline');timeline.replaceChildren();
 const total=current.frames/current.fps;const ruler=make('div','','editor-ruler');for(let i=0;i<=10;i++){const s=make('span',(total*i/10).toFixed(1)+'s');s.style.left=(i*10)+'%';ruler.append(s);}timeline.append(ruler);
 const lane=(name,cls)=>{const row=make('div','','editor-lane'),label=make('span',name,'editor-track-label'),content=make('div','','editor-track '+cls);row.append(label,content);timeline.append(row);return content;};
 const main=lane('视频主轨','editor-main-track');const base=make('button',current.title,'editor-clip');base.type='button';base.style.width='100%';main.append(base);
 const anim=lane(scenes()?'口播镜头':'代码动效','editor-code-track');
 // The source is one intact code composition. These segments locate time; they do not flatten its layers.
 const beats=scenes()?scenes().map((s,i)=>({frame:s.from,title:(i+1)+' · '+(s.text||s.keyword||s.visual)})):current.beats?.length?current.beats:[{frame:0,title:'原工程 · 镜头 / 插画 / 文字'}];
 for(const [i,beat] of beats.entries()){const seg=make('button',beat.title,'editor-clip');seg.type='button';seg.style.left=beat.frame/current.frames*100+'%';seg.style.width=((beats[i+1]?.frame??current.frames)-beat.frame)/current.frames*100+'%';seg.title=beat.title;seg.onclick=e=>{if(e.detail===0)seek(beat.frame);};anim.append(seg);}
 if(scenes()&&current.sound?.cues?.length&&current.sound.profile!=='off'){
  const sounds=lane('动作音效','editor-sound-track'),muted=new Set(current.sound.muted);
  sounds.parentElement.classList.add('editor-sound-lane');
  const ordered=[...current.sound.cues].sort((a,b)=>a.frame-b.frame);
  // Split close pairs vertically. Cap the hit area at the distance to
  // the neighbouring marker on the same row, even after a window resize.
  const rows=ordered.map((cue,i)=>{
   const gap=Math.min(cue.frame-(ordered[i-1]?.frame??-Infinity),(ordered[i+1]?.frame??Infinity)-cue.frame);
   return gap<current.frames*.02?(i%2?'pin-lower':'pin-upper'):'';
  });
  let index=0;
  for(const [i,cue] of ordered.entries()){
   while(index+1<scenes().length&&scenes()[index+1].from<=cue.frame)index++;
   const pin=make('button','','editor-sound-marker'),isMuted=muted.has(scenes()[index].from);
   pin.type='button';pin.dataset.frame=cue.frame;pin.style.left=(100*cue.frame/Math.max(1,current.frames-1))+'%';
   pin.title=(isMuted?'本镜已静音 · ':'')+cueCaption(cue);pin.setAttribute('aria-label','定位音效：'+pin.title);
   pin.classList.toggle('is-muted',isMuted);pin.onclick=()=>seek(cue.frame);
   if(rows[i])pin.classList.add(rows[i]);
   const sameRow=j=>ordered[j]&&(!rows[i]||!rows[j]||rows[i]===rows[j]);
   const left=sameRow(i-1)?i-1:i-2,right=sameRow(i+1)?i+1:i+2;
   const distance=Math.min(cue.frame-(ordered[left]?.frame??-Infinity),(ordered[right]?.frame??Infinity)-cue.frame);
   if(Number.isFinite(distance))pin.style.maxWidth=`max(2px,${distance*100/Math.max(1,current.frames-1)}%)`;
   sounds.append(pin);
  }
 }
 const replacements=lane('素材替换','editor-replace-track');
 for(const e of current.edits){
  const asset=current.assets.find(a=>a.id===e.asset),name=asset?.name||'隐藏元素',b=make('button',name,'editor-clip');
  const slot=scenes()?make('div','','editor-replace-item'):b;
  slot.style.left=e.from/current.frames*100+'%';slot.style.width=(e.to-e.from)/current.frames*100+'%';
  b.type='button';b.title=name+' · '+(e.from/current.fps).toFixed(2)+'–'+(e.to/current.fps).toFixed(2)+'s';
  b.onclick=()=>{if(scenes())return seek(e.from);selected={node:e.node,instance:e.instance??0,label:asset?.name};frame=e.from;command({seek:frame});props();};
  if(scenes()){
   const remove=make('button','×','editor-replace-remove');remove.type='button';
   remove.title='取消替换：'+b.title;remove.setAttribute('aria-label',remove.title);remove.onclick=()=>restoreEdit(e);
   b.title+=' · 点击定位后可取消替换';slot.append(b,remove);
  }
  replacements.append(slot);
 }
 const playhead=make('input');playhead.id='editor-playhead';playhead.type='range';playhead.min=0;playhead.max=current.frames-1;playhead.step=1;playhead.value=frame;playhead.setAttribute('aria-label','时间轴播放头');playhead.oninput=()=>seek(Number(playhead.value));timeline.append(playhead);
 const cursor=make('div','','editor-time-cursor');cursor.id='editor-time-cursor';timeline.append(cursor);
 let elementBox=$e('editor-element-tracks');if(!elementBox){elementBox=make('div');elementBox.id='editor-element-tracks';timeline.after(elementBox);}elementTracks();
 const position=e=>{const r=main.getBoundingClientRect();seek((e.clientX-r.left)/r.width*(current.frames-1));};
 for(const surface of [ruler,main,anim]){surface.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();scrubbing=true;surface.setPointerCapture(e.pointerId);position(e);};surface.onpointermove=e=>{if(scrubbing&&surface.hasPointerCapture(e.pointerId))position(e);};surface.onpointerup=e=>{if(surface.hasPointerCapture(e.pointerId)){position(e);surface.releasePointerCapture(e.pointerId);}scrubbing=false;};surface.onlostpointercapture=()=>{scrubbing=false;};}
 time();
}
function time(){if(!current)return;highlightScene();refreshRestoreAction();$e('editor-time').textContent=(frame/current.fps).toFixed(2)+' / '+(current.frames/current.fps).toFixed(2)+' s';if($e('editor-playhead'))$e('editor-playhead').value=frame;const cursor=$e('editor-time-cursor'),track=page.querySelector('.editor-main-track'),timeline=$e('editor-timeline');if(cursor&&track){const t=track.getBoundingClientRect(),r=timeline.getBoundingClientRect();cursor.style.left=(t.left-r.left+frame/Math.max(1,current.frames-1)*t.width)+'px';}}
function assets(){const grid=$e('editor-assets');grid.replaceChildren();if(!current){grid.append(make('p','选择工程后导入素材','editor-empty'));return;}for(const a of current.assets){const item=make('button','','editor-asset');item.type='button';item.title=(scenes()?'替换当前镜头：':'')+a.name;const visual=make(a.kind==='video'?'video':'img');visual.src=url(current.id,'assets',a.id);if(a.kind==='video'){visual.muted=true;visual.preload='metadata';}else visual.alt=a.name;item.append(visual,make('span',a.name));item.onclick=()=>{if(scenes())return dropMaterial(shotItem(sceneAt()),a.id);const s=$e('editor-replacement');if(!s)return notice('先在预览画面中选中需要替换的元素。');s.value=a.id;s.dispatchEvent(new Event('change'));};grid.append(item);}if(!current.assets.length)grid.append(make('p',scenes()?'在本地素材库选择素材，或点击右上角 + 导入图片和视频。':'暂无素材','editor-empty'));}
// The route is the only source of truth for list, project and back navigation.
let category='', route='', catalog=[], libraryReady=false, libraryScript=null, disposeLibrary=null;
let listSerial=0, librarySerial=0, activeScene=null, panel='local';
const projectType=p=>p.module==='图书剪辑'?'book':'code';
const categoryName=k=>k==='book'?'图书剪辑':'代码动画';
const projectPath=(kind,id='')=>'#projects/'+kind+(id?'/'+id:'');
const scenes=()=>current?.bookScenes?.length?current.bookScenes:null;
const sceneAt=()=>scenes()?.find(s=>frame>=s.from&&frame<s.to);
const frameTime=f=>{const ticks=Math.round(f/current.fps*100);return String(Math.floor(ticks/6000)).padStart(2,'0')+':'+String(Math.floor(ticks/100)%60).padStart(2,'0')+'.'+String(ticks%100).padStart(2,'0');};
function disposePicker(){librarySerial++;disposeLibrary?.();disposeLibrary=null;$e('editor-library').replaceChildren();}
function pauseAll(){command({play:false});page.dataset.playing='';for(const v of page.querySelectorAll('video'))v.pause();}
function resetDesk(){
 ++loading;document.querySelector('.editor-enroll-dialog[open]')?.close();pauseAll();clearTimeout(previewWatch);clearTimeout(poll);disposePicker();
 current=null;mixing=false;$e('editor-sound-detail').hidden=$e('editor-sound').hidden=true;activeScene=selected=null;ready=dirty=picking=scrubbing=rangeScanning=false;elements=[];elementSignature='';frame=seekSerial=0;
 const iframe=$e('editor-frame');iframe.hidden=true;if(iframe.hasAttribute('src'))iframe.removeAttribute('src');
 $e('editor-title').textContent='';$e('editor-meta').textContent='';$e('editor-message').textContent='';
 $e('editor-projects').replaceChildren();$e('editor-scenes').replaceChildren();$e('editor-timeline').replaceChildren();$e('editor-element-tracks')?.remove();
 $e('editor-download').hidden=true;$e('editor-upload').disabled=true;$e('editor-save').disabled=true;
 assets();props();
}
function choosePanel(name){
 panel=name;
 for(const tab of page.querySelectorAll('[data-editor-panel]'))tab.setAttribute('aria-pressed',String(tab.dataset.editorPanel===name));
 const book=category==='book';
 $e('editor-library').hidden=!book||name!=='local';
 $e('editor-imports').hidden=book&&name!=='assets';
 page.querySelector('.editor-inspector').hidden=book&&name!=='properties';
}
function fetchLibrary(){
 if(window.mountEditorLibrary)return Promise.resolve();
 if(!libraryScript)libraryScript=new Promise((resolve,reject)=>{
  const css=make('link');css.rel='stylesheet';css.href='/editor-library.css';document.head.append(css);
  const script=make('script');script.src='/editor-library.js';script.onload=resolve;script.onerror=()=>{libraryScript=null;reject(Error('素材库加载失败，请刷新页面。'));};document.head.append(script);
 });return libraryScript;
}
async function mountLibrary(){
 disposePicker();if(category!=='book'||!libraryReady)return;
 const request=librarySerial,host=$e('editor-library');host.textContent='正在加载本地素材…';
 try{await fetchLibrary();if(request!==librarySerial)return;
  disposeLibrary=window.mountEditorLibrary(host,{project:current,onPick:pickFromLibrary,onNotice:notice});
 }catch(e){if(request===librarySerial)host.textContent=e.message;}
}
async function pickFromLibrary(item){
 if(!current)throw Error('请先打开一个图书工程。');
 if(importing||saving||rangePending)throw Error('正在处理上一个操作，请稍候。');
 const target=current,shot=sceneAt(),element=shot?shotItem(shot):selected,at=frame;
 if(!element)throw Error('先在预览台选择要替换的画面元素。');
 pauseAll();seek(at);importing=true;
 try{
  notice('正在导入 '+item.name+'…');
  const asset=await api('/api/editor/projects/'+target.id+'/library-import',{folder:item.folder,id:item.id});
  if(current!==target)return;
  if(!current.assets.some(a=>a.id===asset.id))current.assets.push(asset);
  assets();props();if(frame!==at)seek(at);
  await dropMaterial(element,asset.id);
 }finally{importing=false;}
}
function shotItem(s){
 const index=scenes().indexOf(s);
 return {node:s.node,instance:0,tag:'div',label:'镜头 '+String(index+1).padStart(2,'0')+' · '+s.visual,shot:s};
}
function highlightScene(){
 const shot=sceneAt();if(!shot||activeScene===shot)return;
 activeScene=shot;selected=shotItem(shot);soundControls();
 const previous=$e('editor-scenes').querySelector('[aria-current]');previous?.removeAttribute('aria-current');
 const index=scenes().indexOf(shot),list=$e('editor-scenes'),row=list.children[index];
 if(row){row.setAttribute('aria-current','true');if(row.offsetTop<list.scrollTop||row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop-20;}
 $e('editor-active-shot').textContent=selected.label+'　'+frameTime(shot.from)+' – '+frameTime(shot.to);
 props();
}
function markRows(){
 if(!scenes())return;
 for(const [i,shot] of scenes().entries()){
  const row=$e('editor-scenes').children[i];if(!row)continue;
  const e=current.edits.find(e=>e.node===shot.node&&(e.instance??0)===0&&e.from<shot.to&&e.to>shot.from);
  const asset=current.assets.find(a=>a.id===e?.asset);
  row.classList.toggle('is-muted',!!current.sound?.muted.includes(shot.from));
  row.classList.toggle('is-changed',!!e);row.querySelector('em').textContent=e?'已替换':shot.visual+(shot.printedPage?' '+shot.printedPage:'');
  row.title=(shot.text||shot.keyword||shot.visual)+(asset?' → '+asset.name:'');
 }
}
function drawScenes(){
 const list=$e('editor-scenes');list.replaceChildren();if(!scenes())return;
 $e('editor-scene-count').textContent=scenes().length+' 镜';
 for(const [i,s] of scenes().entries()){
  const row=make('button','','editor-scene'),top=make('span','','editor-scene-top');row.type='button';row.dataset.from=s.from;
  top.append(make('b',String(i+1).padStart(2,'0')),make('span',frameTime(s.from)),make('em',s.visual));
  row.append(top,make('span',s.text||s.keyword||'无旁白','editor-scene-copy'));
  row.onclick=()=>seek(s.from+Math.min(6,Math.floor((s.to-s.from)/3)));
  list.append(row);
 }
 markRows();highlightScene();
}
function identity(){
 const book=category==='book',hasShots=!!scenes(),editing=!!current;
 page.dataset.category=category;page.dataset.mode=!category?'choose':editing?'edit':'browse';
 $e('editor-chooser').hidden=!!category;$e('editor-desk').hidden=!category;
 $e('editor-back').href=editing?projectPath(category):'#projects';$e('editor-back-label').textContent=editing?'工程列表':'工程分类';
 $e('editor-section').textContent=categoryName(category);
 $e('editor-enroll').hidden=editing;$e('editor-create').hidden=editing;$e('editor-create').href=book?'#book-edit':'#code-animation';
 $e('editor-commands').hidden=!editing;$e('editor-preview').hidden=!editing;$e('editor-bottom').hidden=!editing;
 $e('editor-project-list').hidden=hasShots;$e('editor-scene-pane').hidden=!hasShots;
 $e('editor-materials').hidden=!editing&&(!book||!libraryReady);
 $e('editor-tabs').hidden=!book||!editing;$e('editor-tab-local').hidden=!libraryReady;$e('editor-legacy').hidden=!book||libraryReady;
 $e('editor-active-shot').hidden=!hasShots;$e('editor-pick').hidden=hasShots;
  $e('editor-list-title').textContent=categoryName(category)+'工程';
 choosePanel(book&&libraryReady?'local':'assets');
}
function chooseCompleted(){
 const kind=category,available=state.jobs.filter(job=>{
  const final=job.autoCut?.final;
  return job.status==='done'&&job.final&&final?.published===job.final&&final.recipe?.project&&
     (job.bookId?'book':'code')===kind&&!catalog.some(p=>p.job===job.id&&p.sourceFinal===job.final);
 }).sort((a,b)=>(b.completedAt||b.updated)-(a.completedAt||a.updated));
 const dlg=make('dialog','','editor-enroll-dialog'),heading=make('div','','editor-pane-heading');
 dlg.setAttribute('aria-label','从成片放入工程');
 heading.append(make('h2','从成片放入工程'),button('关闭','x',()=>dlg.close(),'',true));
 const items=make('div','','editor-enroll-items'),status=make('p','','editor-enroll-status');
 status.setAttribute('role','status');dlg.append(heading,items,status);
 if(!available.length)items.append(make('p','没有待加入的'+categoryName(kind)+'成片。已经放入的工程可直接在列表中打开。','editor-empty'));
 for(const job of available){
  const row=make('div','','editor-enroll-row'),video=make('video'),label=make('div');
  video.controls=true;video.preload='metadata';video.playsInline=true;video.src=media(job,job.final)+'#t=0.1';
  video.onplay=()=>{for(const v of items.querySelectorAll('video'))if(v!==video)v.pause();};
  label.append(make('strong',job.title),make('p',new Date((job.completedAt||job.updated)*1000).toLocaleString(),'meta'));
  const use=button('放入工程','folder-plus',async()=>{
   if(importing)return;
   importing=true;items.inert=true;status.textContent='正在准备可编辑副本…';
   try{
    const result=await jobApi(job,'editor-enroll',{confirmed:true});
    if(!dlg.open){await list();return;}
    importing=false;dlg.close();await open(result.id,kind);refresh(true);
   }catch(e){status.textContent=e.message;}finally{importing=false;items.inert=false;}
  });row.append(video,label,use);items.append(row);
 }
 pauseAll();document.body.append(dlg);dlg.onclose=()=>{for(const v of items.querySelectorAll('video'))v.pause();dlg.remove();};dlg.showModal();icons();
}
function drawCatalog(){
 const box=$e('editor-projects');box.replaceChildren();
 for(const k of ['code','book']){
  const size=catalog.filter(p=>projectType(p)===k).length;
  $e('editor-count-'+k).textContent=size+' 个工程';
 }
 if(!category||scenes())return;
 for(const p of catalog.filter(p=>projectType(p)===category)){
  const b=make('div','','editor-project');b.dataset.id=p.id;
  const v=make('video');v.src='/editor-original/'+p.id+'#t=0.1';v.preload='metadata';v.controls=true;v.playsInline=true;
  v.onplay=()=>{for(const other of box.querySelectorAll('video'))if(other!==v)other.pause();command({play:false});};
  const openButton=button(p.title,'folder-open',()=>open(p.id,category));openButton.title=p.title;
  const meta=make('span',(p.frames/p.fps).toFixed(1)+' 秒　·　'+p.width+' × '+p.height+'　·　'+new Date(p.created*1000).toLocaleDateString(),'meta');
  b.append(v,openButton,meta);b.onclick=e=>{if(e.target===b)open(p.id,category);};box.append(b);
 }
 if(!box.children.length){
  const empty=make('div','','editor-empty'),jump=make('a','前往'+categoryName(category),'button');jump.href=$e('editor-create').href;
  empty.append(icon('folder-open'),make('strong','还没有'+categoryName(category)+'工程'),make('p','在'+(category==='book'?'「本书任务」':'任务列表')+'的成片下点击「放入工程」，就能在这里继续剪辑。'),jump);box.append(empty);
 }
 icons();
}
async function list(){
 const request=++listSerial,result=await api('/api/editor/projects');if(request!==listSerial)return;
 catalog=result.projects;libraryReady=!!result.library;drawCatalog();
}
window.allowEditorRoute=next=>{
 if(!page||!route||next===route)return true;
 const busy=mixing||saving||importing||rangePending||document.querySelector('.editor-trim-dialog');
 if(busy||dirty&&!confirm('当前工程尚未保存，放弃修改并离开？')){
  if(busy)notice('请先完成当前操作。');history.replaceState(null,'',route);return false;
 }
 return true;
};
window.hideProjectEditor=()=>{if(!page||!route)return;route='';category='';++listSerial;resetDesk();};
async function open(id,kind){
 const type=kind||projectType(catalog.find(p=>p.id===id)||await api('/api/editor/projects/'+id));
 const path=projectPath(type,id);
 if(location.hash===path)return;
 history.pushState(null,'',path);showStudioPage({focus:true});
}
async function routeDesk(){
 if(route===location.hash)return;
 resetDesk();route=location.hash;const request=loading;
 const match=/^#projects\/(book|code)(?:\/([a-f0-9]{16}))?$/.exec(route);
 category=match?.[1]||'';const id=match?.[2];identity();notice('');
 try{
  if(id)notice('正在打开工程…');
  await list();if(request!==loading)return;
  if(!id){identity();if(category==='book')mountLibrary();return;}
  const detail=await api('/api/editor/projects/'+id);if(request!==loading)return;
  category=projectType(detail);route=projectPath(category,id);if(route!==location.hash)history.replaceState(null,'',route);
  current=detail;savedEdits=editSnapshot(current);identity();drawCatalog();drawScenes();mountLibrary();
  $e('editor-title').textContent=current.title;$e('editor-title').title=current.title;
  $e('editor-frame').src=current.previewOrigin+'/editor-frame/'+id;$e('editor-frame').hidden=false;
  $e('editor-placeholder').hidden=false;$e('editor-placeholder').textContent='正在加载实时预览…';
  $e('editor-save').disabled=true;$e('editor-upload').disabled=$e('editor-export').disabled=$e('editor-pick').disabled=false;
  $e('editor-pick').setAttribute('aria-pressed','false');page.dataset.playing='';
  $e('editor-meta').textContent=current.width+' × '+current.height+' · '+current.fps+' fps';
  assets();tracks();props();time();notice('');exportState(current);icons();
  previewWatch=setTimeout(()=>{if(current?.id===id&&!ready){$e('editor-placeholder').textContent='实时预览未连接';notice('实时预览未连接，请点击预览台的重新连接。');}},15000);
 }catch(e){if(request===loading){identity();notice(e.message);}}
}
function exportState(target){
 if(current!==target)return;const s=target.exportStatus;$e('editor-export').disabled=mixing||!!s?.busy;soundControls();
 if(s?.busy){notice(s.message||'正在导出…');poll=setTimeout(async()=>{try{const d=await api('/api/editor/projects/'+target.id);if(current!==target)return;target.exportStatus=d.exportStatus;exportState(target);}catch(e){if(current===target){target.exportStatus=null;notice(e.message);$e('editor-export').disabled=false;soundControls();}}},1600);return;}
 if(s?.error)return notice(s.error);if(s?.file){const a=$e('editor-download');a.href=url(target.id,'out',s.file)+'?download';a.hidden=false;notice('导出完成 · 修订 '+s.revision);}
}
async function upload(files){
 if(!current||importing)return;const target=current;let last;importing=true;try{for(const f of files){notice('导入 '+f.name);last=await api('/api/editor/projects/'+target.id+'/upload',f);target.assets.push(last);}if(current===target){assets();props();if(last&&scenes()){choosePanel('assets');notice('已导入，点击素材可替换当前镜头。');return;}if(last&&$e('editor-replacement')){$e('editor-replacement').value=last.id;$e('editor-replacement').dispatchEvent(new Event('change'));}notice('素材已导入');}}catch(e){notice(e.message);}finally{importing=false;$e('editor-files').value='';}
}
window.openStudioProject=open;
window.mountProjectEditor=()=>{
 if(page){routeDesk();return;}page=make('main','','project-editor');page.id='project-editor-page';page.hidden=true;
 page.innerHTML=`<div id="editor-heading" tabindex="-1">
 <div id="editor-chooser">
   <h1>工程剪辑</h1><p>选择要继续编辑的工程类型</p>
   <div class="editor-options">
    <a href="#projects/code" class="editor-option" data-category="code"><span class="editor-option-icon"><i data-lucide="code-xml"></i></span><span id="editor-count-code">读取中…</span><strong>代码动画</strong><span class="editor-option-note">调整画面元素，替换插画或视频</span><i data-lucide="arrow-up-right"></i></a>
    <a href="#projects/book" class="editor-option" data-category="book"><span class="editor-option-icon"><i data-lucide="book-open"></i></span><span id="editor-count-book">读取中…</span><strong>图书剪辑</strong><span class="editor-option-note">按口播找镜头，从本地素材库换画面</span><i data-lucide="arrow-up-right"></i></a>
   </div>
 </div>
 <div id="editor-desk" hidden>
 <div class="editor-toolbar"><a id="editor-back" href="#projects"><i data-lucide="arrow-left"></i><span id="editor-back-label">工程分类</span></a><h1 id="editor-section"></h1><span id="editor-title"></span><span id="editor-meta" class="meta"></span><button id="editor-enroll" type="button" class="button"><i data-lucide="folder-input"></i>从成片放入</button><a id="editor-create" class="button" href="#book-edit"><i data-lucide="plus"></i>新建任务</a><div id="editor-commands"></div></div>
 <p id="editor-legacy" class="meta" hidden>当前服务是旧版，重启电脑后打开 CY·Studio 即可使用本地素材库和按口播换镜头。</p><div class="editor-workspace"><aside class="editor-project-pane">
 <div id="editor-project-list"><div class="editor-pane-heading"><h2 id="editor-list-title">成片工程</h2><span id="editor-refresh"></span></div><div id="editor-projects"></div></div>
 <div id="editor-scene-pane" hidden><div class="editor-pane-heading"><h2>口播镜头</h2><span id="editor-scene-count" class="meta"></span></div><div id="editor-scenes"></div></div></aside>
 <section class="editor-media-pane" id="editor-materials">
 <div id="editor-tabs" hidden><button type="button" data-editor-panel="local" id="editor-tab-local">本地素材</button><button type="button" data-editor-panel="assets">已导入</button><button type="button" data-editor-panel="properties">画面调整</button></div>
 <div id="editor-library" hidden></div>
 <input id="editor-files" hidden type="file" multiple accept=".mp4,.mov,.m4v,.webm,.png,.jpg,.jpeg,.webp">
 <div id="editor-imports"><div class="editor-pane-heading"><h2>工程素材</h2><span id="editor-import-button"></span></div><div id="editor-assets"></div></div>
 <div class="editor-inspector"><h2>画面属性</h2><div id="editor-properties"></div></div></section>
 <section class="editor-preview-pane" id="editor-preview"><div class="editor-pane-heading"><h2>预览台</h2><span id="editor-select-button"></span></div><div class="editor-stage"><p id="editor-placeholder">选择一个成片工程</p><iframe id="editor-frame" sandbox="allow-scripts allow-same-origin" title="工程分层预览" hidden></iframe></div><div class="editor-player-bar"><span id="editor-play-button"></span><output id="editor-time">00:00</output></div><div id="editor-active-shot" hidden></div></section></div>
 <div id="editor-bottom"><div class="editor-timeline-heading"><h2>时间轴</h2>
 <div id="editor-sound" role="group" aria-label="动作音效" hidden>
  <label for="editor-sound-profile">全片音效</label>
  <select id="editor-sound-profile" title="只调整动作音效，保留口播和配乐"><option value="original">原版</option><option value="natural">自然</option><option value="soft">轻柔</option><option value="off">关闭音效</option></select>
  <button type="button" class="button" id="editor-sound-shot">关闭本镜音效</button>
  <button type="button" class="button" id="editor-sound-reset" title="恢复原版音效，清除所有镜头的音效修改">还原全部音效</button>
  <span id="editor-sound-count" role="status"></span>
 </div><button type="button" id="editor-cancel-replacement" class="button" hidden><i data-lucide="undo-2"></i>取消替换</button><p id="editor-message" role="status"></p><a id="editor-download" class="button" hidden download>下载成片</a></div><div id="editor-sound-detail" aria-label="本镜音效与选音依据" hidden></div><div id="editor-timeline"></div></div></div><p id="editor-list-notice" role="status" hidden></p></div>`;
 for(const tab of page.querySelectorAll('[data-editor-panel]'))tab.onclick=()=>choosePanel(tab.dataset.editorPanel);
 page.querySelector('.editor-media-pane').addEventListener('click',e=>{if(e.target.closest('.cy-lib-view,.cy-lib-use'))pauseAll();},true);
 window.addEventListener('beforeunload',e=>{if(dirty||mixing){e.preventDefault();e.returnValue='';}});
 document.querySelector('#studio-module-page').before(page);
 $e('editor-enroll').onclick=chooseCompleted;
 $e('editor-cancel-replacement').onclick=()=>restoreEdit(edit());
 $e('editor-sound-profile').onchange=e=>previewSound(e.target.value,current.sound.muted);
 $e('editor-sound-shot').onclick=toggleShotSound;
 $e('editor-sound-reset').onclick=()=>previewSound('original',[]);
 const add=(parent,label,glyph,handler,id,iconOnly=false)=>{const b=button(label,glyph,handler,'',iconOnly);if(id)b.id=id;$e(parent).append(b);return b;};
 add('editor-commands','保存工程','save',()=>save().catch(e=>notice(e.message)),'editor-save').disabled=true;
 add('editor-commands','导出成片','download',async()=>{const target=current;if(!target)return;const b=$e('editor-export');b.disabled=true;try{await save();if(dirty)throw Error('保存期间又有修改，请保存后再导出。');await api('/api/editor/projects/'+target.id+'/export',{});target.exportStatus={busy:true,message:'正在导出…'};clearTimeout(poll);exportState(target);}catch(e){if(current===target){b.disabled=false;notice(e.message);}}},'editor-export').disabled=true;
 add('editor-refresh','刷新工程','refresh-cw',()=>list().catch(e=>notice(e.message)),null,true);
 add('editor-import-button','导入素材','plus',()=>$e('editor-files').click(),'editor-upload',true).disabled=true;
 const pick=add('editor-select-button','选择元素','mouse-pointer-2',()=>{picking=!picking;pick.setAttribute('aria-pressed',String(picking));config();},'editor-pick');pick.disabled=true;
 add('editor-select-button','重新连接预览','refresh-cw',async()=>{if(!current)return;try{const health=await api('/api/health');if(!health.editorOrigin)throw Error('预览服务未启动');current.previewOrigin=health.editorOrigin;ready=false;clearTimeout(previewWatch);$e('editor-placeholder').hidden=false;$e('editor-placeholder').textContent='正在重新连接…';$e('editor-frame').src=current.previewOrigin+'/editor-frame/'+current.id+'?reload='+Date.now();}catch(e){notice(e.message);}},'editor-reconnect',true);
 const preview=page.querySelector('.editor-preview-pane');let expanded=false;
 const fullscreenState=value=>{expanded=value;preview.classList.toggle('editor-preview-expanded',value);full.setAttribute('aria-pressed',String(value));full.title=value?'退出全屏':'全屏预览';full.setAttribute('aria-label',full.title);full.innerHTML='<i data-lucide="'+(value?'minimize':'maximize')+'"></i>';icons();time();};
 const exitPreview=async()=>{if(document.fullscreenElement===preview)await document.exitFullscreen();fullscreenState(false);full.focus();};
 const full=add('editor-select-button','全屏预览','maximize',async()=>{if(expanded){await exitPreview();return;}fullscreenState(true);try{await preview.requestFullscreen();}catch{full.focus();}},'editor-fullscreen',true);full.setAttribute('aria-pressed','false');
 document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&expanded)fullscreenState(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded)exitPreview().catch(e=>notice(e.message));});
 add('editor-play-button','播放 / 暂停','play',()=>{command({play:!page.dataset.playing});page.dataset.playing=page.dataset.playing?'':'true';},null,true);
 $e('editor-files').onchange=()=>upload(Array.from($e('editor-files').files));
 let dragScroll=0,dragY=0;
 const stopDragScroll=()=>{cancelAnimationFrame(dragScroll);dragScroll=0;};
 const scrollTargets=()=>{const box=$e('editor-element-tracks');if(!materialDragging||!box)return stopDragScroll();const r=box.getBoundingClientRect(),edge=44;const delta=dragY<r.top+edge?-Math.ceil((r.top+edge-dragY)/4):dragY>r.bottom-edge?Math.ceil((dragY-r.bottom+edge)/4):0;if(delta)box.scrollTop+=Math.max(-18,Math.min(18,delta));dragScroll=requestAnimationFrame(scrollTargets);};
 const endMaterialDrag=()=>{materialDragging=false;stopDragScroll();page.classList.remove('editor-material-dragging');page.querySelectorAll('.drop-target').forEach(n=>n.classList.remove('drop-target'));elementTracks();};
 $e('editor-assets').addEventListener('dragstart',e=>{const item=e.target.closest('.editor-asset');if(!item)return;if(scenes()){e.preventDefault();return;}const index=Array.from(item.parentElement.children).indexOf(item),asset=current?.assets[index];if(!asset)return;materialDragging=true;command({play:false});page.dataset.playing='';e.dataTransfer.setData('application/x-cy-material',asset.id);e.dataTransfer.effectAllowed='copy';page.classList.add('editor-material-dragging');});
 $e('editor-assets').addEventListener('dragend',endMaterialDrag);
 page.addEventListener('dragover',e=>{if(!materialDragging)return;const box=$e('editor-element-tracks'),r=box?.getBoundingClientRect();if(r&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom){e.preventDefault();dragY=e.clientY;if(!dragScroll)dragScroll=requestAnimationFrame(scrollTargets);}else stopDragScroll();});
 page.addEventListener('drop',()=>{if(materialDragging)endMaterialDrag();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&materialDragging)endMaterialDrag();});
 new MutationObserver(()=>{for(const item of $e('editor-assets').querySelectorAll('.editor-asset')){item.draggable=true;for(const media of item.querySelectorAll('img,video'))media.draggable=false;}}).observe($e('editor-assets'),{childList:true});
 const drop=$e('editor-assets');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag-over');};drop.ondragleave=()=>drop.classList.remove('drag-over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag-over');upload(Array.from(e.dataTransfer.files));};
 window.addEventListener('resize',time);
 window.addEventListener('message',event=>{if(event.source!==$e('editor-frame')?.contentWindow||event.origin!==current?.previewOrigin||!event.data?.cyEditor)return;const d=event.data;if(Array.isArray(d.elements)&&Math.abs(d.atFrame-frame)<=1){elements=d.elements.filter(n=>current.nodes.some(x=>x.id===n.node));const signature=JSON.stringify(elements.map(({node,instance,tag,label})=>[node,instance,tag,label]));if(!materialDragging&&signature!==elementSignature)elementTracks();const heading=$e('editor-element-tracks')?.querySelector('.editor-elements-heading');if(heading)heading.textContent='当前画面可替换元素 · '+(frame/current.fps).toFixed(2)+' s';}});
 window.addEventListener('message',event=>{if(event.source!==$e('editor-frame')?.contentWindow||event.origin!==current?.previewOrigin||!event.data?.cyEditor)return;const d=event.data;if(d.rangeScanning!==undefined)rangeScanning=d.rangeScanning;if(d.elementRange&&rangePending?.request===d.elementRange.request){const pending=rangePending;rangePending=null;d.elementRange.error?pending.reject(Error(d.elementRange.error)):pending.resolve(d.elementRange);}if(d.ready){ready=true;clearTimeout(previewWatch);config();}if(d.rendered){$e('editor-placeholder').hidden=true;}if(d.frame!==undefined&&!rangeScanning&&!scrubbing&&(d.serial===undefined||d.serial===seekSerial)){frame=d.frame;time();}if(d.playing!==undefined)page.dataset.playing=d.playing?'true':'';if(d.selected&&!scenes()){selected=d.selected;if(category==='book')choosePanel('properties');props();notice('已选中 '+(selected.tag==='svg'?'插画':'画面元素'));}if(d.error){$e('editor-placeholder').hidden=false;$e('editor-placeholder').textContent='预览加载失败';notice('预览错误：'+d.error);}});
 routeDesk();icons();
};
})();
