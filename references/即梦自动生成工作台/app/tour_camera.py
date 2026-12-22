"""Different physical camera behavior for self filming and an operator."""
FOLLOW_FRAME='竖屏人物居中，发顶距上沿约占画面高度的22%，双眼约在自上而下31%处，头宽约占画宽的五分之一。画面下沿落在膝盖附近，双肩、双手和大腿自然入画，脚在画外。走动及切镜时维持这个比例，允许手持微动。坐姿或有遮挡时保留相同的头部比例与留白，不强求露膝。'

def framing(camera):
 if camera=='follow':
  return ('镜头与人物当时的双眼等高，标准1倍自然视角平拍。'+FOLLOW_FRAME+
          '跟走、停步、坐下和切镜后保持同样景别，不为拍脚步拉远，不用广角或俯视。')
 adjustment='保持正常手臂距离，不为拍背景伸远或抬高手臂。' if camera=='selfie' else '需要放宽构图时在安全空间内退远。'
 return ('镜头中心与人物当前双眼等高，光轴水平，人物视线平直，构图以胸口以上或自然半身为主。'
         '全程使用标准镜头的自然视角，拒绝广角、0.5倍超广角、鱼眼和边缘拉伸。'
         '画面保留自然头肩比例与少量头顶留白，避免大片地面和头大身短。空间狭窄时取胸口以上，'+adjustment)

def gaze():
 return ('【本镜起始目光】人物从所选区域开始，首帧自然面向镜头，第一句及时开口。'
         '走动时只短暂确认前方路线，再轻松看回镜头，脸部保持可见。')

def selfie_motion():
 return ('【单手自拍的步伐感】本人迈步时，落脚、重心转移带动肩膀和持机手，镜头围绕眼高有清楚可见的上下起伏和轻微左右倾摆。'
         '手腕稍迟回正，步幅改变时晃动强弱也变，脸在画面内自然小幅移动，背景有相应视差。'
         '停步或坐稳后起伏自然收小，保留呼吸和手腕微动。脸和嘴型清晰，不锁脸、不机械匀速摇屏，不用稳定器漂移或后期抖屏。')

def handheld():
 return ('【他拍跟走】仅在步行时由画外摄影者边走边拍，镜头随摄影者自己的落脚和换重心有正常播放能看见的小幅上下起伏、左右轻摆，手腕自然修正。'
         '摄影者和人物步点略有先后，构图轻微迟随，近处边缘与远景有真实视差。人物停下时摄影者稍后收步，起伏随之减小。坐拍或原地时摄影者轻移换位，保留呼吸与手腕微动。'
         '动作松弛，脸与嘴型清楚，不把人脸锁死在同一坐标，不用稳定器匀速滑行、循环摇摆或后期抖屏。')

def motion(camera,area):
 if area in ('car_inside','pool_inside','pool_seated','pool_edge'):
  if camera=='follow' and area=='pool_edge':return handheld()
  source='本人持机手随肩背和呼吸自然微动' if camera=='selfie' else '画外摄影者在安全位置缓慢侧移，呼吸与手腕调整带来轻微不规则晃动'
  return source+'，保持眼高和清晰面部，原地不模拟走路颠簸。'
 return selfie_motion() if camera=='selfie' else handheld()

def eye_level(camera):
 return ('【逐镜眼高平拍】'+framing(camera)+
         '手机竖直。站、坐或走动时按人物实际眼高调整，禁止高举手机向下俯拍、头顶机位或人物抬头追镜头。'
         +('以同一只手向前平持手机，镜头保持在眼睛高度。' if camera=='selfie' else
           '摄影者随人物升降机位，拍坐姿时坐低或蹲低。')+
         '硬切后的第一帧重新按当前眼高平拍。人物或场地参考里的机位、俯拍和广角透视均不沿用。')

def sunny_prompt(task=None):
 import hashlib
 task=task or {};cfg=task.get('tour_settings',{})
 morning=cfg.get('style')!='warm' and int(hashlib.sha256((task.get('id','')+task.get('round_key','')).encode()).hexdigest()[:8],16)%2==0
 time='晴天早晨的清透柔和光线' if morning else '晴天下午的温和自然光线'
 return ('【默认天气与日光】本条行程默认晴朗白天，室外有自然晴天日光和真实天空；'
         '整条行程统一采用'+time+'，温馨休闲的真实日常氛围，不用刺眼正午顶光，不自动切成浓烈日落或夜景。'
         '人物面部选择柔和顺侧光或现实遮阴，不硬晒眯眼，不过曝，不做艳蓝天空滤镜。'
         '室内只按实际窗户、门洞和灯具呈现光线，不能在无窗区域凭空添加阳光束；各段太阳方向、天气和曝光自然连续，'
         '光色由真实光源决定：可以是自然暖光，也可以是柔和中性白光；暖光不通片染橙，白光不发青，不把所有场景套同一滤镜，肤色自然。'
         '同一连续镜头白平衡稳定，走过门洞或窗侧时随实际光源平顺变化；人物与环境光向、色温、阴影和反射协调，不像单独打光后贴入背景。'
         '不自动转阴天、雨天或夜景；仅本条明确另有天气要求时才调整。')

def prompt(camera,area):
 extra='空闲手自然放松，不出现多余手臂。' if camera=='selfie' else ''
 if area in ('pool_inside','pool_seated','pool_edge'):extra+='手机始终高于水面。'
 return eye_level(camera)+motion(camera,area)+extra

def ownership(camera):
 if camera=='selfie':return '【本镜拍摄归属】仅本人持手机前置镜头拍摄，同一持机手保持眼高，另一只手自然放松，不另设跟拍摄影者。'
 return ('【首要机位】仅由画外摄影者手持手机后置镜头，按人物当前眼高平拍，坐拍时降低机位。'
         '人物不持手机，手臂放松，不向镜头伸出持机手臂。摄影者根据发顶留白和膝部下沿调整距离。')

def description(camera):
 return ('手机前置标准视角，眼高平拍，晃动随自己的脚步和手腕变化。' if camera=='selfie' else
         '摄影者眼高平拍，人物居中，发顶留白约22%，画面拍到膝盖附近，摄影者跟走时有步伐起伏，人物停步后摄影者轻移换位。')


def tracking(area, shot=0):
 """Give each operator shot a physical path, including after a hard cut."""
 if area in ('car_inside','pool_seated','pool_inside','cabin','jet_seat','plane_seat'):
  return '人物留在已有支撑内，摄影者从侧前方随说话重心缓缓横移一小段，前后景有轻微视差，保留手持微晃，不模拟行走。'
 path=('摄影者从斜前方跟走，人物放慢时摄影者顺势向侧面挪一步' if not shot else
       '从新角度开始，摄影者沿人物侧前方斜向移动，后半镜继续换位跟随')
 return ('【移动跟拍】走道安全时，人物边讲边自然往前走几步。'+path+
         '，近处物体相对远景掠过。步伐有轻微不规则起伏。短停、坐姿或空间受限时，人物保持支撑，摄影者在安全范围小幅侧移。长镜后半程仍有真实位置变化，不架机、不原地摇屏、不靠变焦。')
