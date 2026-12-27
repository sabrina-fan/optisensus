import { compositionFormat, JM_COMPOSITION_FORMAT } from './composition-policy.ts'

export type CompositionClipProbe = {
  videoStartSeconds: number
  audioStartSeconds: number | null
  containerDurationSeconds: number
  audioDurationSeconds: number | null
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  hasVideo: boolean
  hasAudio: boolean
  videoCodec: string | null
  pixelFormat: string | null
  audioCodec: string | null
  audioSampleRate: number | null
  audioChannels: number | null
}

export type CompositionTiming = { durationSeconds: number; expectedFrameCount: number }
export type CompositionValidation = { ok: true } | { ok: false; reason: string }

const DURATION_TOLERANCE = 0.3
const FRAME_TOLERANCE = 2

export function compositionTimingOf(clips: readonly CompositionClipProbe[]): CompositionTiming {
  let durationSeconds = 0
  let expectedFrameCount = 0
  for (const clip of clips) {
    durationSeconds += clip.durationSeconds
    expectedFrameCount += Math.round(clip.durationSeconds * JM_COMPOSITION_FORMAT.fps)
  }
  return { durationSeconds: Math.round(durationSeconds * 1000) / 1000, expectedFrameCount }
}

function inputProblem(index: number, clip: CompositionClipProbe): string | null {
  const label = `第${index + 1}段`
  if (!clip.hasVideo || clip.videoCodec === null) return `${label}缺少可用的视频流`
  if (!Number.isSafeInteger(clip.width) || clip.width <= 0) return `${label}宽度无效`
  if (clip.durationSeconds <= 0) return `${label}时长无效`
  if (!clip.hasAudio || clip.audioCodec === null) return `${label}缺少音轨`
  if (clip.audioStartSeconds === null) return `${label}音轨起点无效`
  return null
}

export function validateCompositionInputs(clips: readonly CompositionClipProbe[]): CompositionValidation {
  for (const [index, clip] of clips.entries()) {
    const problem = inputProblem(index, clip)
    if (problem !== null) return { ok: false, reason: problem }
  }
  return { ok: true }
}

function streamProblem(output: CompositionClipProbe): string | null {
  if (!output.hasVideo || output.videoCodec === null) return '成片输出缺少视频'
  if (!output.hasAudio || output.audioCodec === null) return '成片输出缺少音轨'
  return null
}

function timingProblem(output: CompositionClipProbe, timing: CompositionTiming): string | null {
  if (Math.abs(output.durationSeconds - timing.durationSeconds) > DURATION_TOLERANCE) {
    return `成片总时长 ${output.durationSeconds}s 与分段之和 ${timing.durationSeconds}s 不一致`
  }
  const frameSeconds = 1 / JM_COMPOSITION_FORMAT.fps
  if (Math.abs(output.videoStartSeconds) > frameSeconds) return '成片视频起点异常'
  if (output.audioStartSeconds === null || Math.abs(output.audioStartSeconds) > frameSeconds) {
    return '成片音轨起点异常'
  }
  if (Math.abs(output.containerDurationSeconds - timing.durationSeconds) > DURATION_TOLERANCE) {
    return '成片容器时长与分段之和不一致'
  }
  if (
    output.audioDurationSeconds === null ||
    Math.abs(output.audioDurationSeconds - timing.durationSeconds) > DURATION_TOLERANCE
  ) {
    return '成片音轨时长与分段之和不一致'
  }
  if (Math.abs(output.frameCount - timing.expectedFrameCount) > FRAME_TOLERANCE) {
    return `成片帧数 ${output.frameCount} 与分段之和 ${timing.expectedFrameCount} 不一致`
  }
  return null
}

function formatProblems(output: CompositionClipProbe, firstWidth: number): Array<[boolean, string]> {
  const format = compositionFormat(firstWidth)
  return [
    [
      output.width !== format.width || output.height !== format.height,
      `成片分辨率 ${output.width}×${output.height} 不符合要求`,
    ],
    [Math.abs(output.fps - format.fps) > 0.01, `成片帧率 ${output.fps} 不符合要求`],
    [output.videoCodec !== format.videoCodec, `成片视频编码 ${output.videoCodec} 不符合要求`],
    [output.pixelFormat !== format.pixelFormat, `成片像素格式 ${output.pixelFormat ?? '未知'} 不符合要求`],
    [output.audioCodec !== format.audioCodec, `成片音频编码 ${output.audioCodec} 不符合要求`],
    [
      output.audioSampleRate !== format.audioSampleRate,
      `成片采样率 ${output.audioSampleRate ?? '未知'} 不符合要求`,
    ],
    [
      output.audioChannels !== format.audioChannels,
      `成片声道数 ${output.audioChannels ?? '未知'} 不符合要求`,
    ],
  ]
}

function outputProblem(
  output: CompositionClipProbe,
  timing: CompositionTiming,
  firstWidth: number,
): string | null {
  const stream = streamProblem(output)
  if (stream !== null) return stream
  const timingIssue = timingProblem(output, timing)
  if (timingIssue !== null) return timingIssue
  for (const [failed, message] of formatProblems(output, firstWidth)) {
    if (failed) return message
  }
  return null
}

export function validateCompositionOutput(
  output: CompositionClipProbe,
  inputs: readonly CompositionClipProbe[],
): CompositionValidation {
  const first = inputs[0]
  if (!first) return { ok: false, reason: '成片缺少首段' }
  const problem = outputProblem(output, compositionTimingOf(inputs), first.width)
  return problem === null ? { ok: true } : { ok: false, reason: problem }
}
