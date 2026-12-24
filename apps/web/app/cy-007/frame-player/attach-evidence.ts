import type {
  AttachEvidence,
  AttachGateInput,
  AttachGateResult,
  GateBlocker,
  MediaVersion,
  PositionSuccess,
} from './positioning-types.ts'

interface BlockerEntry {
  code: GateBlocker
  prompt: string
  waiting: boolean
}

function validDimensions(width: number | null, height: number | null): boolean {
  return (
    typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  )
}

function selectionBlockers(selection: AttachGateInput['selection']): BlockerEntry[] {
  if (selection === null) {
    return [
      {
        code: 'version-unknown',
        prompt: '无法确定当前版本，请重新选择',
        waiting: false,
      },
    ]
  }
  if (!selection.ok) {
    return [
      {
        code: selection.code,
        prompt: selection.userPrompt,
        waiting: false,
      },
    ]
  }
  return []
}

function mediaBlockers(input: AttachGateInput): BlockerEntry[] {
  if (!input.mediaLoaded) {
    return [{ code: 'media-loading', prompt: '视频未加载，请稍候等待就绪', waiting: true }]
  }
  if (!validDimensions(input.width, input.height)) {
    return [{ code: 'no-dimensions', prompt: '视频无有效尺寸，请稍候等待就绪', waiting: true }]
  }
  return []
}

function locatingBlockers(locating: boolean): BlockerEntry[] {
  return locating ? [{ code: 'locating', prompt: '正在定位当前画面，请稍候', waiting: true }] : []
}

function displayBlockers(input: AttachGateInput): BlockerEntry[] {
  if (input.displayConfirmed) return []
  return [
    {
      code: 'display-unconfirmed',
      prompt: input.displayPrompt ?? '尚未核对所见版本与画面，请拖动或暂停后重试',
      waiting: false,
    },
  ]
}

function availabilityBlockers(input: AttachGateInput): BlockerEntry[] {
  const entries: BlockerEntry[] = []
  if (!input.imageInputAvailable) {
    entries.push({
      code: 'image-input-unavailable',
      prompt: '图片输入不可用，暂不能附图',
      waiting: false,
    })
  }
  if (input.busy) entries.push({ code: 'busy', prompt: '处理中，暂不能附图', waiting: false })
  if (input.sending) entries.push({ code: 'sending', prompt: '正在发送，暂不能附图', waiting: false })
  if (input.taskPaused) {
    entries.push({ code: 'task-paused', prompt: '任务已暂停，暂不能附图', waiting: false })
  }
  return entries
}

export function evaluateAttachGate(input: AttachGateInput): AttachGateResult {
  const entries = [
    ...selectionBlockers(input.selection),
    ...mediaBlockers(input),
    ...locatingBlockers(input.locating),
    ...displayBlockers(input),
    ...availabilityBlockers(input),
  ]
  return {
    enabled: entries.length === 0,
    waiting: entries[0]?.waiting ?? false,
    prompt: entries[0]?.prompt ?? null,
    blockers: entries.map((entry) => entry.code),
  }
}

export function buildAttachEvidence(position: PositionSuccess, version: MediaVersion): AttachEvidence {
  const timeBase = position.timeBase
  const fromPixels = position.observed.source === 'frame-pixels'
  const observationSource =
    position.observed.source === 'frame-pixels'
      ? '实际画面观测：浏览器像素解码版本码与帧号（合成样片可见条码），并用 requestVideoFrameCallback 核对呈现时间'
      : position.observed.source === 'test-double'
        ? '固定注入测试替身：仅用于分支演练，不代表真实画面观测'
        : '未知：未提供独立画面观测来源'
  const unknowns = fromPixels
    ? [
        position.exactPosition.presentedMediaTimeSeconds === null
          ? '未读取浏览器呈现帧时间，只能由回读与版本映射计算'
          : '浏览器呈现时间来自合成样片，不代表真实素材的解码结果',
        '服务端取帧、图片摘要与计量未涉及',
      ]
    : ['真实解码画面的实际 PTS 未在此预览实测', '服务端取帧、图片摘要与计量未涉及']
  const presentedText =
    position.exactPosition.presentedMediaTimeSeconds === null
      ? '未读取'
      : `${position.exactPosition.presentedMediaTimeSeconds}s（${position.exactPosition.presentedMediaTimeMs} ms）`
  return {
    versionId: version.id,
    filename: version.filename,
    kind: version.kind,
    revision: version.revision,
    marker: version.marker,
    frameIndex: position.frameIndex,
    framePts: position.framePts,
    originalPts: position.originalPts,
    timeBase: { ...timeBase },
    displayIntervalMs: [...position.displayIntervalMs],
    requestedSeconds: position.exactPosition.requestedSeconds,
    readbackSeconds: position.exactPosition.readbackSeconds,
    readbackMs: position.exactPosition.readbackMs,
    savedPlayerSeconds: position.savedPlayerSeconds,
    attachmentLabel: position.attachmentLabel,
    materialVersion: `${version.filename} · ${version.id} · ${version.kind} · 修订 ${version.revision} · 标记 ${version.marker}`,
    actualFrameTime: `帧 #${position.frameIndex} · PTS ${position.framePts}（原 ${position.originalPts}） · 时基 ${timeBase.num}/${timeBase.den} · 回读 ${position.exactPosition.readbackSeconds}s（${position.exactPosition.readbackMs} ms） · 呈现 ${presentedText} · 区间 [${position.displayIntervalMs[0]}, ${position.displayIntervalMs[1]}) ms · 观测 ${position.observed.versionMarker}#${position.observed.frameLabel}（${observationSource}）`,
    observationSource,
    image: '未涉及（本播放器只验证定位，不调用截图或上传接口）',
    usage: '未涉及（未提交任务，无用量与扣额）',
    evidenceKind: '模拟',
    imageStatus: '未涉及',
    usageStatus: '未涉及',
    unknowns,
    status: '已记录附图定位（浏览器本地模拟，未派发）',
    simulated: true,
  }
}
