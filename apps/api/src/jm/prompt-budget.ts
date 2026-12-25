import { JmError } from './errors.ts'

export const JM_MAX_PROMPT_CHARS = 15_000
export const JM_PROMPT_TEXT_BUDGET = 14_500
export const JM_PROMPT_DEDUPE_THRESHOLD = 10_000
export const JM_SEGMENT_MIN_SECONDS = 5
export const JM_SEGMENT_MAX_SECONDS = 30
export const JM_MAX_SEGMENTS = 200
export const JM_MAX_WARDROBE_LENGTH = 4_000

const PROTECTED_START = '\ue000STUDIO_PROTECTED_'
const PROTECTED_END = '\ue001'
const SHOT_TABLE_MARKER = /全片约\d+个完整镜头/u
const QUOTE_OPEN: Readonly<Record<string, string>> = { '“': '”', '「': '」', '『': '』' }

const RULE_SHORTENERS: readonly (readonly [string, string])[] = [
  [
    '【真实拍摄质感】整段是现实生活中用相机实拍的真人口播，人物与环境均为真实写实风格。人物保留与参考视频一致的自然皮肤纹理、毛孔、细微肤色差异、真实发丝与眼睛湿润反光，牙齿和嘴唇质感自然；不过度磨皮、美颜、锐化或柔光，不出现塑料皮肤、蜡像脸、假人、数字人渲染感、卡通或游戏CG质感。衣服有真实织物纹理、自然褶皱与重量，皮革、木材、金属、玻璃和水面按实际材质呈现细节与反射；不出现塑料布景、平面贴图、虚拟棚景或过度光滑的物体。人物与背景的光照方向、接触阴影、反射、透视和景深符合真实物理空间，色彩与曝光自然，人物融入现场，不抠图、不贴脸、不悬浮，不用夸张电影滤镜、虚假泛光或过度虚化掩盖背景。',
    '【真实拍摄质感】真人与环境均如现实相机实拍，保留自然皮肤纹理、毛孔、发丝与材质褶皱反射；禁过度磨皮、美颜、塑料皮肤、数字人、CG感及抠图悬浮。现场光向、色温、曝光、阴影与景深相容。',
  ],
  [
    '【亲和自然表情】默认像与熟人平常聊天，面部放松、眉眼舒展、有交流感，嘴角允许自然放平，正常讲话时不刻意保持笑容。重要词语可以短暂认真、专注、加重一点，之后回到自然交流，不强行用笑收尾；不皱眉训人、不用命令腔。不全程傻笑、持续提嘴角、露齿或固定咧嘴，不虚假哈哈大笑，不新增笑声、不用笑代替台词，不影响嘴型和说话清晰度。',
    '【亲和自然表情】像和熟人聊天，眉眼放松、嘴角可放平；重点可短暂认真，不强行笑收尾、不训人，禁固定咧嘴或新增笑声，不影响嘴型清晰度。',
  ],
  [
    '【自然说话起伏】保持参考人物的音色、口音与身份，音色稳定不等于语调平直。音高、轻重、音量和节奏随语义小幅自然起伏：解释时平和，关键字稍加重、语气略坚定，转折处轻微变化，句尾自然收声；疑问句只按原句语义自然扬起，不机械播报、不突然换声线。按标点自然短停，不拖字、不长停、不抢读，不改总台词和分段时长，不新增笑声或感叹词。',
    '【自然说话起伏】保持参考音色、口音与身份，音高重音随语义小幅起伏，解释平和、重点稍重、句尾收声，禁机械播报或换声线，按标点短停不抢读。',
  ],
  [
    '【人声与环境声层次】人物说话始终近、清楚、位于听觉前景，环境声保持低于人声但清楚可辨；任何瞬时环境声都不遮盖辅音、字句或句尾收声。环境底声自然连续、不突增或抽吸弹回，只保留当前地点真实存在的一两类声源。禁止BGM、配乐、歌曲、节奏音轨、提示音、夸张后期音效、独立旁白或额外可辨认人声；参考音频仅参考音色，不复制其背景杂音。',
    '【人声与环境声层次】人声近且清楚在前景，环境声低于人声不遮盖字句，自然连续不抽吸；禁止BGM、配乐、提示音、后期音效与额外人声。',
  ],
]

export function utf16Length(text: string): number {
  let codeUnits = 0
  for (let index = 0; index < text.length; index += 1) {
    codeUnits += 1
  }
  return codeUnits
}

export function codePointLength(text: string): number {
  let count = 0
  for (const _char of text) {
    void _char
    count += 1
  }
  return count
}

export function normalizePromptText(text: string): string {
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
}

export function validatePromptBudget(text: string): number {
  const count = utf16Length(text)
  if (count > JM_PROMPT_TEXT_BUDGET) {
    throw new JmError(
      'JM_PROMPT_TOO_LONG',
      `提示词仍有${count}字符，超过安全提交长度${JM_PROMPT_TEXT_BUDGET}（即梦上限${JM_MAX_PROMPT_CHARS}）；请精简自定义内容，台词和镜头未截断，未上传或扣积分`,
    )
  }
  return count
}

export function validateSegmentDuration(value: unknown, index: number): number {
  const valid =
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= JM_SEGMENT_MIN_SECONDS &&
    value <= JM_SEGMENT_MAX_SECONDS
  if (!valid) {
    throw new JmError(
      'JM_SEGMENTS_INVALID',
      `第${index}段须有台词，时长为${JM_SEGMENT_MIN_SECONDS}—${JM_SEGMENT_MAX_SECONDS}整秒`,
    )
  }
  return value
}

function splitUnits(text: string): string[] {
  const result: string[] = []
  const stack: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string
    const closing = QUOTE_OPEN[ch]
    if (closing !== undefined) stack.push(closing)
    else if (stack.length > 0 && ch === stack[stack.length - 1]) stack.pop()
    if ((ch === '。' || ch === '；' || ch === '\n') && stack.length === 0) {
      result.push(text.slice(start, i + 1))
      start = i + 1
    }
  }
  if (start < text.length) result.push(text.slice(start))
  return result
}

function protectStrings(text: string, protectedTexts: readonly string[]) {
  const unique = [...new Set(protectedTexts.filter((value) => value.length > 0))].sort(
    (left, right) => right.length - left.length,
  )
  const saved: [string, string][] = []
  let current = text
  for (const value of unique) {
    if (!current.includes(value)) continue
    const token = `${PROTECTED_START}${saved.length}${PROTECTED_END}`
    if (current.includes(token)) {
      throw new JmError('JM_PROMPT_INVALID', '提示词包含保留标记，请修改该标记文字')
    }
    saved.push([token, value])
    current = current.replaceAll(value, token)
  }
  return { current, saved }
}

function shortenBoilerplate(text: string): string {
  let result = text
  for (const [original, shortened] of RULE_SHORTENERS) {
    result = result.replaceAll(original, shortened)
  }
  return result
}

function dedupeRepeatedUnits(text: string): string {
  if (utf16Length(text) <= JM_PROMPT_DEDUPE_THRESHOLD) return text
  const marker = SHOT_TABLE_MARKER.exec(text)
  const cut = marker ? marker.index : text.length
  const prefix = text.slice(0, cut)
  const suffix = text.slice(cut)
  const seen = new Set<string>()
  const kept: string[] = []
  for (const unit of splitUnits(prefix)) {
    const key = unit.trim()
    if (utf16Length(key) < 16 || !seen.has(key)) kept.push(unit)
    seen.add(key)
  }
  return `${kept.join('')}${suffix}`
}

export function compactPrompt(text: string, protectedTexts: readonly string[] = []): string {
  const { current, saved } = protectStrings(text, protectedTexts)
  let next = dedupeRepeatedUnits(shortenBoilerplate(current))
  for (const [token, value] of [...saved].reverse()) {
    next = next.replaceAll(token, value)
  }
  return next
}
