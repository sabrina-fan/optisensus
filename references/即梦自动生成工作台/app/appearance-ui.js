function appearanceLocked(){return !!(current&&(current.spent||current.segments.some(s=>s.file||['submitted','submitting','uncertain'].includes(s.status))))}
function shootingValue(){return $('shooting_mode')?.value||current?.shooting_mode||'tripod'}
function appearanceBody(){return {wardrobe:$('wardrobe').value,scene:$('scene').value,shooting_mode:shootingValue(),...(typeof tourForm==='function'?tourForm():{})}}
function appearanceChanged(){return !!current&&(['wardrobe','scene'].some(k=>$(k).value.trim()!==(current[k]||'').trim())||shootingValue()!==(current.shooting_mode||'tripod')||(typeof tourSettingsChanged==='function'&&tourSettingsChanged()))}
function renderShooting(){
 let preview=$('cameraPreview');if(!preview)return;
 let selfie=shootingValue()==='selfie';
 let value=$('scene')?.value;
 let scene=(state.styles?.scene||[]).find(x=>x.description===value||x.legacy_descriptions?.includes(value));
 let car=scene?.context==='vehicle'&&!selfie;
 preview.classList.toggle('selfie',selfie);
 $('cameraExample').src='/assets/styles/'+(car?'camera-car-side':('camera-'+(selfie?'selfie':'tripod')))+'.svg';
 $('cameraExample').alt=car?'车内旁侧机位与人物构图示意':selfie?'手机前置手持自拍示意':'固定机位示意';
 $('cameraDescription').textContent=car?'人物坐主驾驶，相机位于副驾一侧，按坐姿眼高水平拍摄，使用标准视角。人物偏左，方向盘在右边缘、中控在下方，运动座椅与内饰可辨，保留手势空间。固定机位，车辆停在路外独立停车位；人物可以略微前倾、调整肩背或短暂侧看。后续段只在开头对齐第一段尾帧，段内自然活动。示意图只展示角度，不指定人物或服装。':selfie?'手机前置标准视角自拍，镜头与双眼等高、保持水平，镜头随呼吸和重心自然微动。图片为构图示意。':'固定机位用标准视角眼高平拍，人物自然说话和小幅手势，适合室内与外景。图片为构图示意。';
 if(scene?.exterior_label)$('cameraDescription').textContent+=' 车外环境：'+scene.exterior_label+'，轻松享受生活的感觉；建筑、路缘和车位布局随第一段尾帧保持一致；敞篷时可有轻微风吹发梢、衣料和已有叶片。';
 if(scene?.posture)$('cameraDescription').textContent+=' 人物位置：'+scene.posture+'。可在原座位或拍摄区域自然调整姿态。';
 if(scene?.lighting)$('cameraDescription').textContent+=' 光线：'+scene.lighting+'。';
}
function changeShooting(){dirty=true;renderShooting();renderAppearance()}
function renderAppearance(){
 if(!current||!$('appearanceStatus'))return;
 renderShooting();
 const changed=appearanceChanged(),locked=appearanceLocked(),active=state.busy||uploading||['running','reviewing','transcribing','calibrating','assembling'].includes(current.status);
 $('appearanceStatus').textContent=changed?(locked?'当前选款尚未应用。本轮已有视频，点击“在当前任务重新制作”，从第一段换装换景；旧视频保存在历史中。':'当前选款尚未保存，请点击“保存全部修改”，让生成提示词使用新选款。'):(locked?'本轮继续生成会保持第一段的服装与场景。制作新造型请点击“在当前任务重新制作”。':'已保存的生成服装：'+current.wardrobe+'；生成场景：'+current.scene+'；拍摄方式：'+((current.shooting_mode||'tripod')==='selfie'?'手机手持自拍':'固定机位'));
 $('appearanceStatus').classList.toggle('danger',changed);
 if(current.production_mode==='tour')$('appearanceStatus').textContent=changed?'当前选款或带看设置尚未保存，请先保存；已有视频请在当前任务重新制作。':locked?'本轮按已保存的地点、动作和服装分镜继续，人物与音色一致；临时换装只按分镜执行。':'场景带看已保存；基础服装：'+current.wardrobe+'。各段地点、动作、临时服装见上方分镜。';
 $('applyAppearance').disabled=active||locked;
 $('copyAppearance').disabled=active;
}
function ensureAppearanceApplied(){if(appearanceChanged())throw Error(appearanceLocked()?'选中的服装、场景与拍摄方式尚未应用，请先点击“在当前任务重新制作”':'选中的服装、场景与拍摄方式尚未保存，请先点击“保存全部修改”')}
async function applyAppearance(){return saveAll()}
function copyAppearance(){askRestart()}
