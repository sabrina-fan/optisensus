import { areas } from './qa-jmscenes-areas.mts'
import { words } from './qa-jmscenes-tour-words.mts'
import { tourPrompt } from './qa-jmscenes-tour.mts'

// tour_route.py:5–62,115–156。手选直连、经实际中间区域、楼梯和公共通道四种情况。
const paths = [
  ['villa', 'kitchen', 'terrace', '客厅'],
  ['factory', 'production', 'packing', ''],
  ['yacht', 'deck', 'upper', ''],
  ['cruise', 'lounge', 'promenade', ''],
  ['coast', 'boardwalk', 'cafe', ''],
  ['city', 'park', 'bookstore', '同一街区人行通道'],
] as const
export const walks = paths.map(([theme, start, end, via]) => ({
  from: areas.find((a) => a.theme === theme && a.area === start)!,
  to: areas.find((a) => a.theme === theme && a.area === end)!,
  via,
}))
export function walking({ from, to, via }: (typeof walks)[number], id: string, round: string) {
  const bridge =
    from.theme === 'yacht'
      ? '本路线包含游艇同一艘船上相邻甲板层的真实短台阶，台阶、扶手和落脚处清楚可见；逐阶慢走或留在安全平层；不安排特意扶靠栏杆，不把楼层压成一个平面。持机者顺向迈步，镜头随脚步自然起伏，不倒退上楼下楼。'
      : '两区域由实际门洞或开放通道在短距离内相连，按真实通道依次经过，不因为两个区域同属一个地点就把它们贴在一起或穿墙到达。'
  const motion =
    from.lens === 'selfie'
      ? '自拍持机手不换手，手机随人物走动，空闲手放松；只通过已经敞开的门洞，不虚构开关门动作。'
      : '摄影者沿安全净空短距离侧移或退让，保留自己落脚时的轻微起伏；保持人物与门口、家具的真实前后景视差，不越墙穿家具，不连续匀速倒退。'
  const journey =
    '本段是同一地点内的短距离步行路线：从' +
    from.title +
    '自然走到' +
    to.title +
    '。终点空间：' +
    to.description +
    '。路线依次为：' +
    [from.title, via, to.title].filter(Boolean).join(' → ') +
    '。' +
    bridge +
    '这是一条按真实场地确认的步行路线。有场地参考时按真实布局和可达性；不能在本段自然时长内到达时，不伪造门洞或把长距离压缩为几步。只有一个镜头时留在起点附近继续口播，不硬赶路或新增切镜。开头在起点自然交流并开始慢走，短句收声可稍停，长句可边走边讲，不为等整句说完在原构图停住超过8秒；不加速赶路、不倒退走、不瞬移，不穿过家具、墙体或门板。全程以正常步行口播为主，到终点自然收稳。走动必须在同一个完整长镜头内连续完成，一到两个区域不切镜；路线不新增镜头，不增加生成段数。同段服装、持机手、已有物件始终一致，不临时换装、不进入泳池、不上下车；只有本路线已明确的短台阶才允许换层，不临时造楼梯。跨主题或远地点用另一完整片段硬切，不挤进本路线。' +
    motion
  const light =
    '光线符合现场天气与时段，阴影、反射、透视和接触关系一致；高级整洁不等于全新无纹理，物品只保留低调合理的使用痕迹，不刻意做脏做旧。'
  return tourPrompt(from, id, round)
    .replace(/本段从所选区域开场.*?【连续走路口播】/u, journey + '【连续走路口播】')
    .replace(light, '起点环境只在起点空间适用：' + light)
    .replace(
      '【正常使用中的场景】',
      '走到终点后，以下仅在终点适用，光线和环境声随真实门洞与遮挡平顺变化：' +
        light +
        words.physical[to.physical] +
        '【正常使用中的场景】',
    )
    .replace('【亲和自然表情】', '室内外连接时风只影响实际开放位置，不把室外风吹进封闭室内。【亲和自然表情】')
    .replace(
      '同一区域内保持相同声源方向、远近和自然可辨的音量，跨段不突然变成另一个声场。',
      '终点区域：' +
        words.sound[to.sound] +
        '。声场只随真实走近、门洞、舱门、墙体遮挡逐渐变化；进入室内海风和车流自然变远变闷，走到开放甲板海浪应清楚可辨，不在起点提前全量叠放终点声音。',
    )
    .replace(
      '不插入特写或反打；',
      '不插入特写或反打；沿已确认路线连续走动，保持真实位置与物件状态，不回到起点；',
    )
}
