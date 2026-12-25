import { MAX_SCENES, MOTIONS, STUDIO_FPS } from './studio-constants.ts'
import type { StudioCaption, StudioLock, StudioScene } from './studio-types.ts'

type SceneBuildResult =
  | { ok: true; value: StudioScene[] }
  | { ok: false; code: 'BOOK_SCENE_LIMIT'; message: string }

function sceneTokens(text: string): string[] {
  const raw = text
    .split(/[，。！？、：；,!?;:\s]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && part.length <= 22)
  if (raw.length > 0) return raw.slice(0, 4)
  const compact = text.replace(/\s+/gu, '')
  const chunks: string[] = []
  for (let index = 0; index < compact.length && chunks.length < 4; index += 12) {
    chunks.push(compact.slice(index, index + 12))
  }
  return chunks
}

function sceneTitleOf(text: string, tokens: readonly string[]): string {
  const first = tokens[0]
  const candidate = first && first.length >= 2 ? first : text
  return Array.from(candidate).slice(0, 22).join('')
}

function preferredMotions(
  text: string,
  isFirst: boolean,
  isLast: boolean,
): { motions: string[]; reason: string } {
  if (isLast) return { motions: ['book-close'], reason: '结尾收束到书本' }
  if (isFirst) return { motions: ['type-reveal'], reason: '开场逐字揭示主题' }
  if (['对比', '不同', '两种', '分别'].some((word) => text.includes(word))) {
    return { motions: ['split-compare', 'grid-explode'], reason: '段落包含对比关系' }
  }
  if (['第一', '步骤', '流程', '然后', '接下来'].some((word) => text.includes(word))) {
    return { motions: ['step-route', 'timeline-path'], reason: '段落包含步骤流程' }
  }
  if (['书里', '书中', '章节', '目录', '这本书'].some((word) => text.includes(word))) {
    return { motions: ['page-focus', 'page-turn'], reason: '段落引用书中内容' }
  }
  return { motions: ['branch-map', 'keyword-stack', 'orbit-detail'], reason: '补充知识要点展示' }
}

function groupCaptions(captions: readonly StudioCaption[]): StudioCaption[][] {
  const groups: StudioCaption[][] = []
  let current: StudioCaption[] = []
  const threshold = 4.3 * STUDIO_FPS
  for (const caption of captions) {
    current.push(caption)
    const first = current[0]!
    const endsSentence = /[。！？!?；;]$/u.test(caption.text.trim())
    if (caption.to - first.from >= threshold && (endsSentence || current.length >= 4)) {
      groups.push(current)
      current = []
    }
  }
  if (current.length > 0) groups.push(current)
  return groups
}

function chooseMotion(
  preference: { motions: string[]; reason: string },
  used: Set<string>,
  isLast: boolean,
): { motion: string; reason: string } {
  const candidates = preference.motions.filter((motion) => {
    if (used.has(motion)) return false
    if (motion === 'book-close' && !isLast) return false
    return true
  })
  const fallback = MOTIONS.filter((motion) => !used.has(motion) && (motion !== 'book-close' || isLast))
  const motion = candidates[0] ?? fallback[0] ?? 'keyword-stack'
  used.add(motion)
  return {
    motion,
    reason: candidates.length > 0 ? preference.reason : '避开已使用动效，保持主动态唯一',
  }
}

export function buildScenes(locked: StudioLock, pageRefs: readonly number[]): SceneBuildResult {
  const groups = groupCaptions(locked.captions)
  if (groups.length > MAX_SCENES) {
    return {
      ok: false,
      code: 'BOOK_SCENE_LIMIT',
      message: '文案超过当前12种独立主动态的容量，请拆成多条视频；不会重复套用同一个动效填充。',
    }
  }
  const used = new Set<string>()
  const scenes: StudioScene[] = groups.map((group, index) => {
    const text = group.map((caption) => caption.text).join('')
    const tokens = sceneTokens(text)
    const isFirst = index === 0
    const isLast = index === groups.length - 1
    const preference = preferredMotions(text, isFirst, isLast)
    const chosen = chooseMotion(preference, used, isLast)
    const from = group[0]?.from ?? 0
    const nextFirst = groups[index + 1]?.[0]?.from
    const to = Math.max(from + 1, nextFirst ?? locked.frames)
    const page = pageRefs.length > 0 ? pageRefs[Math.min(index, pageRefs.length - 1)]! : 1
    return {
      id: `scene-${index + 1}`,
      from,
      to,
      title: sceneTitleOf(text, tokens),
      text,
      tokens,
      motion: chosen.motion,
      reason: chosen.reason,
      page,
      media: null,
    }
  })
  return { ok: true, value: scenes }
}
