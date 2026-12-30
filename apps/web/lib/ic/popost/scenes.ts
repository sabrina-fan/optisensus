import type { PopostScene } from '../../popost-types.ts'

export function moveScene(scenes: PopostScene[], index: number, direction: -1 | 1) {
  const target = index + direction
  const scene = scenes[index]
  if (!scene || !scenes[target]) return scenes
  const next = scenes.slice()
  next.splice(index, 1)
  next.splice(target, 0, scene)
  return next
}

// 长行优先在自然停顿处换镜。无标点时避开 UTF-16 代理对。
function breakAt(line: string) {
  if (line.length <= 112) return line.length
  let fallback = 0
  for (let i = 16; i < 112; i++) {
    if (!'。！？!?；，,'.includes(line.charAt(i))) continue
    if (i >= 45) return i + 1
    fallback = i + 1
  }
  return fallback || ((line.codePointAt(103) ?? 0) > 65535 ? 103 : 104)
}

function sceneOf(text: string, number: number): PopostScene {
  const divider = text.search(/[|｜]/u)
  const pause = text.search(/[。！？!?：:，,；;]/u)
  const explicit = divider > 0 && text.slice(0, divider).trim().length <= 42
  const titleEnd = explicit
    ? divider
    : pause > 0 && pause < 24
      ? pause + 1
      : text.length <= 24
        ? text.length
        : 0
  const heading = text.slice(0, titleEnd).trim()
  const body = text.slice(explicit ? divider + 1 : titleEnd).trim()
  // 服务端要求标题非空。自动编号不应进入旁白。
  return {
    heading: heading || '镜头 ' + number,
    body,
    narration: heading ? null : text,
    seconds: Math.max(3, Math.ceil(text.length / 4)),
    visualVersionId: null,
    audioVersionId: null,
  }
}

export function splitScenes(script: string) {
  const source = script.trim()
  if (!source) throw new Error('请先输入文案。')
  if (source.length > 4000) throw new Error('文案不能超过 4000 字，请分成多个工程。')
  const scenes: PopostScene[] = []
  for (const raw of source.split(/\r?\n/u)) {
    let line = raw.trim().replaceAll('\t', ' ')
    if (Array.from(line).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
      throw new Error('文案包含无效字符，请检查后重试。')
    while (line) {
      if (scenes.length === 12) throw new Error('拆分后超过 12 镜，请缩短文案或分成多个工程。')
      const end = breakAt(line)
      scenes.push(sceneOf(line.slice(0, end).trim(), scenes.length + 1))
      line = line.slice(end).trimStart()
    }
  }
  return scenes
}
