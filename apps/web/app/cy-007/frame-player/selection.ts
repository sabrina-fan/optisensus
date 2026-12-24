import type {
  Fail,
  PlayerCandidate,
  SelectionFailureCode,
  SelectionResult,
  SelectVersionInput,
} from './positioning-types.ts'
import { validVersionShape } from './version-validation.ts'

function selectionFailure(
  code: SelectionFailureCode,
  reason: string,
  userPrompt: string,
): Fail<SelectionFailureCode> {
  return { ok: false, code, reason, userPrompt }
}

export function selectPlayerVersion(input: SelectVersionInput): SelectionResult {
  let chosen: PlayerCandidate | undefined
  let reason: 'stage-match' | 'details-last' | 'output-click'
  if (input.entry === 'output') {
    const outputId = input.clickedOutputId ?? ''
    if (outputId.trim() === '') {
      return selectionFailure('output-not-found', '未提供输出视频编号', '无法确定所选输出视频，请重新选择')
    }
    chosen = input.candidates.find(
      (candidate) =>
        candidate.slot === 'output' &&
        candidate.version.kind === 'output' &&
        candidate.version.id === outputId,
    )
    if (!chosen) {
      return selectionFailure('output-not-found', '未找到所选输出视频', '无法确定所选输出视频，请重新选择')
    }
    reason = 'output-click'
  } else {
    const mainMatches = input.candidates
      .filter(
        (candidate) =>
          candidate.slot === 'main' &&
          candidate.version.kind !== 'material' &&
          candidate.version.kind === input.currentStage,
      )
      .sort((left, right) => left.order - right.order)
    if (mainMatches.length > 0) {
      chosen = mainMatches[0]!
      reason = 'stage-match'
    } else {
      const details = input.candidates
        .filter((candidate) => candidate.slot === 'detail' && candidate.version.kind !== 'material')
        .sort((left, right) => left.order - right.order)
      chosen = details[details.length - 1]
      if (!chosen) {
        return selectionFailure(
          'version-unknown',
          '未匹配当前阶段播放器且无可用详情播放器',
          '无法确定当前版本，请重新选择',
        )
      }
      reason = 'details-last'
    }
  }
  if (!validVersionShape(chosen.version)) {
    return selectionFailure('version-unknown', '版本信息不完整', '无法确定当前版本，请重新选择')
  }
  if (chosen.version.revision !== input.projectRevision) {
    return selectionFailure(
      'revision-stale',
      '所选版本修订与当前工程修订不一致',
      '工程修订已更新，请重新选择版本',
    )
  }
  return { ok: true, version: chosen.version, reason }
}
