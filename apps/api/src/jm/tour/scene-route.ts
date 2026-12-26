import { areaOf } from './catalog.ts'
import { cameraAt, poolAreas } from './camera.ts'
import { routeProfile } from './routes.ts'
import type { WorkSegment } from './segment-model.ts'
import { endingRole } from './ending.ts'
import type { TourPlanData } from './types.ts'

function transition(current: TourPlanData, previous?: TourPlanData) {
  if (!previous || current.theme !== previous.theme) return ''
  const from = previous.movement === 'walk' ? previous.end_area : previous.area
  const same =
    from === current.area
      ? '上一段在同一' + current.title + '结束，本段仍在该区域自然活动；从当前位置接着自然口播。'
      : ''
  return (
    same +
    (previous.area === 'garden' && poolAreas.includes(current.area)
      ? '上一段为同一泳池旁，本段是稍后已换好池内服装并在浅水位置站稳或坐稳的新镜头；泳池轮廓、池沿、建筑、天气和光向沿用同一设定，不在画面中瞬间变衣或跳入水中。'
      : '')
  )
}
export function journey(work: readonly WorkSegment[], item: WorkSegment) {
  const { tour: data } = item
  const { theme, shot_end_area: end, title } = data
  const next = areaOf(theme, end)
  if (data.cut_policy === 'reframe' && next) {
    return (
      '【本段两镜头场景推进】第一镜在' +
      title +
      '，第二镜必须已经来到' +
      next.title +
      '，后景主体、空间功能与人物实际位置明显变化。两镜头之间在完整句子后硬切，只省略两处之间的路程；每一个镜头内部动作连贯，跨切点不要求姿态像素对齐，不生成瞬移过程。起点的车内限制、固定支撑和环境声只适用于第一镜，不能把它们锁死到第二镜；第二镜遵守该处真实支撑与设施。第二镜机位：' +
      cameraAt(data, end).instruction +
      '。两个镜头沿用同一人物、服装、音色、天气和同一场地的合理布局，不改变脸型、发型或车型，不添加文案和素材均未提及的产品。在可步行区域自然走路口播，镜头始终对准人物；两镜都不加环境空镜或道具演示。'
    )
  }
  return walk(work, item)
}
function walk(work: readonly WorkSegment[], item: WorkSegment) {
  const { tour: data, position } = item
  const { theme, area, title } = data
  const start = transition(data, work[position - 1]?.tour)
  const path = routeProfile(theme, area, data.end_area)
  const target = areaOf(theme, data.end_area)
  if (data.movement !== 'walk' || !path || !target)
    return (
      start +
      (endingRole(work, position) === 'closing'
        ? '结尾段留在所选区域，保持倒数第二段同类站坐姿态，平稳收尾。'
        : '本段从所选区域开场，人物只在该区域自然走路口播。车内、浅水和坐拍保持原支撑。') +
      '若前后段仍是同一地点或相邻区域，沿用同一建筑布局、车辆、家具、天气、光向、服装及物件款式；分段间用完整镜头后的自然硬切，不要求像素级对齐姿态。泳池边转池内只在分段硬切后开始，保持同一泳池轮廓、池沿材质与天气，不在镜头内瞬间入水或变衣。'
    )
  return (
    start +
    '本段是同一地点内的短距离步行路线：从' +
    title +
    '自然走到' +
    target.title +
    '。终点空间：' +
    target.description +
    '。路线依次为：' +
    path.titles.join(' → ') +
    '。' +
    (path.stairs
      ? '本路线包含游艇同一艘船上相邻甲板层的真实短台阶，台阶、扶手和落脚处清楚可见；逐阶慢走或留在安全平层；不安排特意扶靠栏杆，不把楼层压成一个平面。持机者顺向迈步，镜头随脚步自然起伏，不倒退上楼下楼。'
      : '两区域由实际门洞或开放通道在短距离内相连，按真实通道依次经过，不因为两个区域同属一个地点就把它们贴在一起或穿墙到达。') +
    '这是一条按真实场地确认的步行路线。有场地参考时按真实布局和可达性；不能在本段自然时长内到达时，不伪造门洞或把长距离压缩为几步。只有一个镜头时留在起点附近继续口播，不硬赶路或新增切镜。开头在起点自然交流并开始慢走，短句收声可稍停，长句可边走边讲，不为等整句说完在原构图停住超过8秒；不加速赶路、不倒退走、不瞬移，不穿过家具、墙体或门板。全程以正常步行口播为主，到终点自然收稳。' +
    (data.cut_policy === 'continuous'
      ? '走动必须在同一个完整长镜头内连续完成，一到两个区域不切镜；路线不新增镜头，不增加生成段数。'
      : '仅在已批准的例外边界整句后切镜，省略路程或较长动作；下一镜头沿用已确认的后续位置与物件，不回到起点；路线不额外新增镜头，不增加生成段数。') +
    '同段服装、持机手、已有物件始终一致，不临时换装、不进入泳池、不上下车；只有本路线已明确的短台阶才允许换层，不临时造楼梯。跨主题或远地点用另一完整片段硬切，不挤进本路线。' +
    (cameraAt(data).hand
      ? '自拍持机手不换手，手机随人物走动，空闲手放松；只通过已经敞开的门洞，不虚构开关门动作。'
      : '摄影者沿安全净空短距离侧移或退让，保留自己落脚时的轻微起伏；保持人物与门口、家具的真实前后景视差，不越墙穿家具，不连续匀速倒退。')
  )
}
