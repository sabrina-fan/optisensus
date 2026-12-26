import { original } from './jm-007-original-factory.mts'
import { words } from './qa-jmscenes-tour-words.mts'
export const one = '我们先从生产区慢慢走向包装区。'
export const two = '一起看这里的日常流程。'
// tour_continuity.py:44–99、tour_pacing.py:36–59。14 字与 10 字在 21 秒内按整句分镜。
// 首镜 12.25 秒，两个中点 6.125、16.625 按原版 round(...,2) 取偶。
const follow =
  '继续沿安全路线随行，步伐有轻微起伏。人物短停或保持坐姿时摄影者自然侧移，保留视差。句末自然收稳。'
const timeline =
  '0—6.12秒：' +
  words.walk +
  '6.12—12.25秒：' +
  follow +
  '12.25—16.62秒：' +
  words.walk +
  '16.62—21秒：' +
  follow
function between(source: string, from: string, to: string) {
  return source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)))
}
// tour_shot_route.py:64–92。生产区与检验区使用相同的工厂现场约束和环境声。
export function cutPrompt(id: string, round: string) {
  const base = original(0, id, round)
  const camera = between(base, '【逐镜眼高平拍】', '【画面限制】')
  const route =
    '【本段两镜头场景推进】第一镜在相关产品生产区，第二镜必须已经来到产品检验区，后景主体、空间功能与人物实际位置明显变化。两镜头之间在完整句子后硬切，只省略两处之间的路程；每一个镜头内部动作连贯，跨切点不要求姿态像素对齐，不生成瞬移过程。起点的车内限制、固定支撑和环境声只适用于第一镜，不能把它们锁死到第二镜；第二镜遵守该处真实支撑与设施。第二镜机位：' +
    camera +
    '。两个镜头沿用同一人物、服装、音色、天气和同一场地的合理布局，不改变脸型、发型或车型，不添加文案和素材均未提及的产品。在可步行区域自然走路口播，镜头始终对准人物；两镜都不加环境空镜或道具演示。'
  const room = between(base, '光线符合现场天气与时段', '【亲和自然表情】')
  const sound = words.sound.in24
  const movement = between(base, '；' + words.walk, '，对应台词')
  const next = movement.replace(
    '摄影者从斜前方跟走，人物放慢时摄影者顺势向侧面挪一步',
    '从新角度开始，摄影者沿人物侧前方斜向移动，后半镜继续换位跟随',
  )
  const shots =
    '本段只有2个确认镜头，按以下时间安排：0—12.25秒：按确认的第一构图连续自然交流，完整说完当前最后一句并收稳动作；当前镜头内部保持连续，不再加切镜，不省略任何台词；构图：从相关产品生产区直接以人物为主体、眼高平拍。' +
    movement +
    '，对应台词“' +
    one +
    '”。12.25—21秒：前一句最后一个字完整说完后硬切，第一帧已是确认的第二构图；从下一整句继续，人物身份、服装、光线与物件状态一致，声音自然衔接，不重演上一镜头动作；当前镜头内部保持连续，不再加切镜，不省略任何台词；构图：硬切后直接从产品检验区开始，以人物为主体平拍，原区域已经离开画面。' +
    next +
    '，对应台词“' +
    two +
    '”。'
  return base
    .replace('生成24秒', '生成21秒')
    .replaceAll('一起看看', '一起看')
    .replace(
      '整组场景风格：',
      '【以下起点活动限制仅用于第一镜，第二镜按其已选区域与真实支撑拍摄，不锁在起点】整组场景风格：',
    )
    .replace(
      /本段从所选区域开场.*?【连续走路口播】.*?镜头始终面向/u,
      route +
        '【连续走路口播】本段按时间表在完整句子结束后硬切一次，第二镜直接在已选区域从人物镜头开始。镜头始终面向',
    )
    .replace(/0—6秒：.*?【逐句情绪/u, timeline + '【逐句情绪')
    .replace(
      room,
      '【逐镜现场环境】第一镜仅适用：' +
        room +
        '。第二镜仅适用：' +
        room +
        '。硬切后环境声按第二镜位置自然变化，底声清楚可辨但低于人声，人物同一音色连续讲述。第二镜现场声：' +
        sound +
        '。',
    )
    .replace(
      /【本段环境声】.*?【人声与环境声层次】/u,
      '【逐镜环境声】第一镜：' +
        sound +
        '。第二镜：' +
        sound +
        '。硬切到新区域后按新位置和遮挡自然改变现场声，原区域声不能继续覆盖全段，同一人物声线和响度自然连贯。【人声与环境声层次】',
    )
    .replace(/本段只有1个确认镜头.*?按约1.04字/u, shots + '按约1.14字')
}
// 23/40 × 21 秒。二进制浮点 12.074999999999999… 略小于十进制中点。
// 两镜分别在 6.035、16.535 附近分拍。40/21 的语速保留两位。
const longerOne = '我们先从生产区慢慢走向包装区，沿着旁边的通道前行。'
const longerTwo = '一起看这里的日常流程，了解产品的工序。'
export const longer = longerOne + longerTwo
export function unevenCut(id: string, round: string) {
  return cutPrompt(id, round)
    .replaceAll(one, longerOne)
    .replaceAll(two, longerTwo)
    .replaceAll('12.25秒', '12.07秒')
    .replaceAll('12.25—', '12.07—')
    .replaceAll('6.12', '6.04')
    .replaceAll('16.62', '16.54')
    .replace('按约1.14字', '按约1.90字')
}
