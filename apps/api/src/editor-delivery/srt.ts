import type { EditorSnapshot, EditorSubtitle } from '../editor/types.ts'

const MAX_HOURS = 99

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

export function srtTimestamp(frame: number, fps: number): string {
  const totalMs = Math.max(0, Math.round((frame / fps) * 1000))
  const ms = totalMs % 1000
  const totalSeconds = Math.floor(totalMs / 1000)
  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const minutes = totalMinutes % 60
  const hours = Math.min(MAX_HOURS, Math.floor(totalMinutes / 60))
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(ms, 3)}`
}

function cueOf(subtitle: EditorSubtitle, index: number, fps: number): string {
  const start = srtTimestamp(subtitle.fromFrame, fps)
  const end = srtTimestamp(subtitle.toFrame, fps)
  return `${index + 1}\n${start} --> ${end}\n${subtitle.text}`
}

export function buildSubtitleSrt(snapshot: EditorSnapshot): Buffer {
  const { fps } = snapshot.source
  const cues = snapshot.subtitles.map((subtitle, index) => cueOf(subtitle, index, fps))
  const text = cues.length === 0 ? '\n' : `${cues.join('\n\n')}\n`
  return Buffer.from(text, 'utf8')
}
