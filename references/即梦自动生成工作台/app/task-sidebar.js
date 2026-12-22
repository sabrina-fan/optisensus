let taskListKey='',taskDeleteId=null,taskFoldState={};
try{taskFoldState=JSON.parse(localStorage.getItem('talking-task-folds')||'{}')||{}}catch{}
function saveTaskFolds(){try{localStorage.setItem('talking-task-folds',JSON.stringify(taskFoldState))}catch{}}
function taskDate(task){return (task.created||task.updated||'').slice(0,10)||'其他任务'}
function setTaskGroup(day,open){taskFoldState[day]=!open;saveTaskFolds()}
function foldTasks(collapsed){
 for(const task of state.tasks||[])taskFoldState[taskDate(task)]=collapsed;
 saveTaskFolds();taskListKey='';renderTasks();
}
function renderTasks(){
 const key=JSON.stringify([state.tasks,state.task_trash,current?.id]);if(key===taskListKey)return;taskListKey=key;
 const groups=new Map();for(const task of state.tasks||[]){const day=taskDate(task);if(!groups.has(day))groups.set(day,[]);groups.get(day).push(task)}
 const days=[...groups.keys()].sort().reverse();
 const markup=days.map((day,groupIndex)=>{
  const tasks=groups.get(day),open=taskFoldState[day]===undefined?groupIndex===0:!taskFoldState[day];
  return '<details class="task-group" '+(open?'open':'')+' data-day="'+esc(day)+'" ontoggle="setTaskGroup(this.dataset.day,this.open)"><summary>'+esc(day)+'<small>'+tasks.length+'条</small></summary>'+tasks.map(task=>{
   const label=task.name+'（'+task.id.slice(-4)+'）';
   return '<div class="taskitem '+(current?.id===task.id?'active':'')+'"><button class="task-open" title="'+esc(task.name)+'" onclick="selectTask(\''+task.id+'\')"><strong>'+esc(task.name)+'</strong><small>'+(task.production_mode==='tour'?'场景带看':'连续口播')+' · '+esc(labels[task.status]||task.status)+' · '+task.spent+'/'+task.budget+'积分</small></button><button class="task-delete" aria-label="删除任务：'+esc(label)+'" onclick="askDeleteTask(\''+task.id+'\')">删除</button></div>';
  }).join('')+'</details>';
 }).join('');
 const trash=state.task_trash||[],wasTrashOpen=$('taskTrash')?.open||false;
 $('tasks').innerHTML=(markup||'<p class="note">还没有口播任务</p>')+'<details id="taskTrash" class="task-trash" '+(wasTrashOpen?'open':'')+'><summary>任务回收站（'+trash.length+'）</summary><p>删除后可恢复；已导出的成片保留。</p>'+trash.map(task=>'<div class="task-trash-row"><span>'+esc(task.name)+'<small>'+esc(task.deleted_at)+'</small></span><button aria-label="恢复任务：'+esc(task.name)+'" onclick="restoreTask(\''+task.id+'\')">恢复</button></div>').join('')+'</details>';
}
function askDeleteTask(id){
 if(uploading||state.busy){toast('请等待当前上传或后台任务结束后再删除');return}
 const task=state.tasks.find(t=>t.id===id);if(!task)return;
 taskDeleteId=id;$('taskDeleteName').textContent='删除“'+task.name+'”？'+(current?.id===id&&dirty?'当前未保存的修改会丢弃。':'');
 $('taskDeleteModal').classList.remove('hidden');$('confirmTaskDelete').focus();
}
function cancelTaskDelete(){taskDeleteId=null;$('taskDeleteModal').classList.add('hidden')}
async function deleteTask(){await act(async()=>{
 const id=taskDeleteId;if(!id)return;if(uploading||state.busy)throw Error('请等待当前任务结束后再删除');
 $('confirmTaskDelete').disabled=true;identitySwitching=true;identityVersion++;
 try{
  if(current?.id===id)for(const player of document.querySelectorAll('#editor video,#editor audio')){player.pause();player.removeAttribute('src');player.load()}
  await api('/api/task/delete',{id,confirmed:true});
  if(current?.id===id){current=null;dirty=false;}
  cancelTaskDelete();await refresh();
  if(!current&&state.tasks.length){current=await api('/api/task?id='+state.tasks[0].id);render();taskListKey='';renderTasks()}
  else if(!current){$('editor').classList.add('hidden');$('welcome').classList.remove('hidden');$('heading').textContent='把文案，变成你的口播视频'}
  toast('任务已移入回收站，可在左侧恢复');
 }catch(error){if(current)render();throw error}finally{$('confirmTaskDelete').disabled=false;identitySwitching=false;}
})}
async function restoreTask(id){await act(async()=>{
 if(uploading)throw Error('请等待上传完成后再恢复任务');
 const restored=await api('/api/task/restore',{id});await refresh();
 if(!current){current=restored;dirty=false;render();taskListKey='';renderTasks()}
 toast('任务已恢复，素材、分段和积分记录保持原样');
})}
