import { original } from './jm-007-original-factory.mts'
import type { areas } from './qa-jmscenes-areas.mts'
import { words as w } from './qa-jmscenes-tour-words.mts'

export type Area = (typeof areas)[number]
export type Product = keyof typeof w.products
export const products = Object.keys(w.products) as Product[]
export const details = '  宠物样品 $& 🧵\n第二行  '
// tour.py:206–245。沿用独立工厂首段 24 秒、两句、单镜，时间轴 0/6/12/18/24。
// 替换完整的可变区间，保留非工厂区域两次描述和原文重复句号。
function scenery(row: Area, product?: Product) {
  const { theme, description, title, extras } = row
  const [name, process] = product
    ? w.products[product]
    : ['文案所述产品', '仅展示文案或产品参考素材中明确存在的成品、检查和包装；未提供制造资料时不臆造具体工序']
  const detail =
    theme === 'factory'
      ? '背景仅保留' +
        name +
        '的相关陈设：' +
        (product ? details : '') +
        '。符合实际用途的背景工序：' +
        process +
        '。'
      : description + '。'
  return (
    '场景：' +
    w.places[theme] +
    ' · ' +
    title +
    '。' +
    description +
    '。' +
    detail +
    (extras ? '背景可有符合区域用途的工作人员、顾客或路人，各自自然活动。' : '画面只有主人物出镜。')
  )
}
function environment(text: string, row: Area) {
  return text
    .replace(/生产、检验、仓储.*?【正常使用中的场景】/u, w.physical[row.physical] + '【正常使用中的场景】')
    .replace(
      /设备维护正常.*?同一地点再次出现/u,
      w.themes[row.theme] + '。' + w.local[row.life] + w.props[row.props] + '同一地点再次出现',
    )
    .replace(/起点或本区域：.*?。同一区域内/u, '起点或本区域：' + w.sound[row.sound] + '。同一区域内')
}
function selfie(text: string, water: boolean) {
  const motion = water
    ? '本人持机手随肩背和呼吸自然微动，保持眼高和清晰面部，原地不模拟走路颠簸。'
    : w.selfMotion
  return text
    .replace(
      /【首要机位】.*?【画面限制】/u,
      w.selfOwner +
        '【逐镜眼高平拍】' +
        w.selfFrame +
        w.selfEye +
        motion +
        '空闲手自然放松，不出现多余手臂。【画面限制】',
    )
    .replaceAll(
      '继续沿安全路线随行，步伐有轻微起伏。人物短停或保持坐姿时摄影者自然侧移，保留视差。句末自然收稳。',
      w.selfBeat,
    )
    .replace(
      /【移动跟拍】.*?，对应台词/u,
      '；' + w.selfOwner + '；本镜头机位：' + w.selfFrame + motion + '，对应台词',
    )
}
function cameraText(text: string, lens: Area['lens']) {
  if (lens === 'selfie' || lens === 'water') text = selfie(text, lens === 'water')
  if (lens === 'car' || lens === 'seated' || lens === 'cabin')
    text = text.replace(/【移动跟拍】.*?；【首要机位】/u, w.fixedTrack + '；【首要机位】')
  if (lens === 'car' || lens === 'seated')
    text = text.replaceAll(
      /【他拍跟走】.*?后期抖屏。/gu,
      '画外摄影者在安全位置缓慢侧移，呼吸与手腕调整带来轻微不规则晃动，保持眼高和清晰面部，原地不模拟走路颠簸。',
    )
  return text
}
function direction(input: string, { lens, area, theme }: Area) {
  const text = cameraText(input, lens)
  if (lens === 'car') return text.replaceAll(w.walk, w.car)
  if (theme === 'villa' && area === 'garden')
    return text.replace('整组场景风格：', w.restriction.garden + '整组场景风格：')
  if (lens !== 'seated' && lens !== 'water' && lens !== 'edge') return text
  const action =
    (lens === 'seated' ? '在已有浅水座位坐稳' : '在浅水区双脚着底站稳') +
    '，手机高于水面，面对镜头连续口播，保持原支撑，仅有自然呼吸与肩背微动。'
  return text
    .replace('【画面限制】', '手机始终高于水面。【画面限制】')
    .replaceAll(w.walk, action)
    .replace(
      /本段唯一服装：.*?整组场景风格：/u,
      '本段唯一服装：' +
        w.poolOutfit +
        '。同一人物身份、脸型、发型、年龄与音色不变。本段按已确认的服装拍摄，换装只在硬切离场期间发生。' +
        w.restriction[lens] +
        '整组场景风格：',
    )
}
export function tourPrompt(row: Area, id: string, round: string, product?: Product) {
  const template = original(0, id, round)
  const styled = template
    .replace(/场景：产品工厂.*?本段唯一服装：/u, () => scenery(row, product) + '本段唯一服装：')
    .replace(/明亮整洁厂区。.*?已提供场地参考时/u, w.palette[row.theme][row.style] + '已提供场地参考时')
    .replace(/真实工作参观氛围.*?【普通手机/u, (match) =>
      row.theme === 'factory' ? match : w.leisure + '【普通手机',
    )
  const lit =
    row.style === 'warm' ? styled.replace('晴天早晨的清透柔和光线', '晴天下午的温和自然光线') : styled
  return direction(environment(lit, row), row)
}
