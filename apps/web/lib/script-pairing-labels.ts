import type { ScriptDocumentView, ScriptDraftView, ScriptPairingVideoView } from './script-pairing-types.ts'

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'm4v', 'webm'] as const
const SCRIPT_EXTENSIONS = ['txt', 'md'] as const

const REASON_LABELS: Readonly<Record<string, string>> = {
  missing_word_timing: '缺少词级时间',
  missing_confidence: '缺少置信度',
  missing_word_evidence: '缺少词级证据',
  word_timestamps_missing: '缺少词时间戳',
  partial_word_timing: '词时间不完整',
  invalid_word_timing: '词时间无效',
  missing_sentence_timing: '缺少句级时间',
  partial_sentence_timing: '句时间不完整',
  invalid_sentence_timing: '句时间无效',
}

function fileExtension(fileName: string): string | undefined {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) return undefined
  return fileName.slice(dot + 1).toLowerCase()
}

export function isVideoFileName(fileName: string): boolean {
  const extension = fileExtension(fileName)
  return extension !== undefined && (VIDEO_EXTENSIONS as readonly string[]).includes(extension)
}

export function isScriptFileName(fileName: string): boolean {
  const extension = fileExtension(fileName)
  return extension !== undefined && (SCRIPT_EXTENSIONS as readonly string[]).includes(extension)
}

export function choiceSelectValue(video: ScriptPairingVideoView): string {
  if (video.choice === 'script' && video.scriptId !== null) return `script:${video.scriptId}`
  return video.choice === 'script' ? 'auto' : video.choice
}

function scriptNameById(scripts: readonly ScriptDocumentView[], scriptId: string | null): string | undefined {
  if (scriptId === null) return undefined
  return scripts.find((script) => script.scriptId === scriptId)?.fileName
}

export function autoScriptName(
  video: ScriptPairingVideoView,
  scripts: readonly ScriptDocumentView[],
): string | undefined {
  const scriptId =
    video.pairing.status === 'auto_matched'
      ? video.pairing.scriptId
      : video.choice === 'auto' && video.pairing.candidates.length === 1
        ? (video.pairing.candidates[0]?.scriptId ?? null)
        : null
  return scriptNameById(scripts, scriptId)
}

export function pairingStatusText(
  video: ScriptPairingVideoView,
  scripts: readonly ScriptDocumentView[],
): string {
  const paired = video.pairing.status
  if (paired === 'auto_matched') {
    return `自动配对：${scriptNameById(scripts, video.pairing.scriptId) ?? '同名文案'}`
  }
  if (paired === 'selected') {
    return `已选择：${scriptNameById(scripts, video.pairing.scriptId) ?? '所选文案'}`
  }
  if (paired === 'none') return '不使用文案'
  if (paired === 'ambiguous')
    return `同名多份待选择：${video.pairing.candidates.map((item) => item.fileName).join('、')}`
  return '未找到同名文案（缺稿）'
}

export function activeScriptId(video: ScriptPairingVideoView): string | null {
  return video.pairing.scriptId ?? (video.choice === 'script' ? video.scriptId : null)
}

export function needsManuscript(video: ScriptPairingVideoView): boolean {
  return video.pairing.status === 'missing' || video.pairing.status === 'none'
}

export function reasonLabel(reason: string): string {
  const label = REASON_LABELS[reason]
  return label === undefined ? reason : `${label}（${reason}）`
}

export function reasonLabels(reasons: readonly string[]): string {
  return reasons.map(reasonLabel).join('、')
}

export function formatTime(value: number | null): string {
  return value === null ? '缺失' : `${value}ms`
}

export function draftStatusText(draft: ScriptDraftView): string {
  if (draft.status === 'generating') return '转写生成中，请刷新底稿。'
  if (draft.status === 'failed') return '转写失败，原片与手稿已保留。'
  return draft.reviewRequired ? '底稿已生成，含待核项。' : '底稿已生成。'
}
