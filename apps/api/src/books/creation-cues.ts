import { createHash } from 'node:crypto'
import { STUDIO_FPS } from './studio-constants.ts'
import type { StudioScene } from './studio-types.ts'
import type { MotionCue } from './creation-cue-pool.ts'

type Family = MotionCue['kind']
function protectedShot(scene: StudioScene) {
  const { text, motion } = scene
  return (
    ('proof' in scene && !!scene.proof) ||
    ('mark' in scene && scene.mark === 'cross') ||
    !text.trim() ||
    scene.to - scene.from < STUDIO_FPS * 0.62 ||
    motion === 'page-focus' ||
    motion === 'book-close'
  )
}

function semanticChoices(text: string): Family[] | undefined {
  if (/对比|不同|区别|对照|两种|左右两/u.test(text)) return ['split', 'line', 'frame']
  if (/输入|写文案|生成|问AI|使用AI/iu.test(text)) return ['type', 'stack', 'scan']
  if (/第[一二三]步|接下来|清单|步骤/u.test(text)) return ['bar', 'stack', 'line']
  if (/测量|尺寸|重点|标记|划线/u.test(text)) return ['track', 'line', 'scan']
  if (/点开|点击|按钮|链接/u.test(text)) return ['ring', 'track', 'pop']
  return undefined
}

function preferences({ text, motion }: StudioScene, index: number): Family[] {
  if (!index) return ['wipe', 'frame', 'stamp', 'pop', 'split', 'scan', 'bar', 'ring']
  if (/书|读完|翻阅/u.test(text)) return ['frame', 'track', 'stamp', 'line']
  if (motion === 'split-compare') return ['split', 'line', 'frame']
  if (motion === 'page-turn') return ['line', 'scan', 'bar', 'frame']
  if (motion === 'step-route' || motion === 'timeline-path') return ['bar', 'track', 'line']
  if (index % 3 === 2) return []
  return ['pop', 'frame', 'stack', 'wipe']
}

function allowed(scene: StudioScene, index: number) {
  if (protectedShot(scene)) return []
  const choices = semanticChoices(scene.text) ?? preferences(scene, index)
  return /不|没|别|错|吗|[？?]|收益|保证|赚|到手|佣金|成交|销量|订单|月入/u.test(scene.text)
    ? choices.filter((kind) => kind !== 'stamp')
    : choices
}

export function directCues(scenes: readonly StudioScene[], pool: readonly MotionCue[], seed: string) {
  const recent: Family[] = []
  const counts = new Map<string, number>()
  return scenes.map((source, index): StudioScene => {
    const scene = { ...source }
    delete scene.motionCue
    if (index === scenes.length - 1) return scene
    const choices = allowed(scene, index)
    const scores = pool
      .filter((c) => choices.includes(c.kind))
      .map((cue) => {
        const entropy =
          createHash('sha256')
            .update(JSON.stringify([seed, index, scene.text, cue.id]))
            .digest()
            .readUInt32BE() /
          2 ** 32
        const score =
          Number(recent.at(-1) === cue.kind) * 1000 +
          (counts.get(cue.id) ?? 0) * 20 +
          Number(recent.includes(cue.kind)) * 10 +
          choices.indexOf(cue.kind) * 0.8 +
          entropy
        return { cue, score }
      })
    scores.sort((a, b) => a.score - b.score || a.cue.id.localeCompare(b.cue.id))
    const selected = scores[0]?.cue
    if (!selected) return scene
    counts.set(selected.id, (counts.get(selected.id) ?? 0) + 1)
    recent.push(selected.kind)
    if (recent.length > 3) recent.shift()
    return { ...scene, motionCue: { ...selected } }
  })
}

export function cueUsage(scenes: readonly StudioScene[]) {
  const names = new Map<string, string>()
  let motionCount = 0
  for (const { motionCue } of scenes) {
    if (!motionCue) continue
    motionCount++
    names.set(motionCue.id, motionCue.name)
  }
  return { motionCount, motionIds: [...names.keys()], motionNames: [...names.values()] }
}
