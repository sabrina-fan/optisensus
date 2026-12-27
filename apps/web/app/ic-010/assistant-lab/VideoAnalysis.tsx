import { asRecord } from '../../../lib/identity-client.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { Data } from './use-media-chat.ts'

export function visionChoice(model: ModelCapability) {
  const auth = model.authorization
  if (
    !model.available ||
    model.purpose !== 'text.generate' ||
    !model.capabilities.includes('text.generate') ||
    !model.capabilities.includes('vision.analyze') ||
    !auth.authorized ||
    auth.state !== 'active' ||
    (auth.expiresAt !== null && !(Date.parse(auth.expiresAt) > Date.now()))
  )
    return []
  const { modelId, configVersion, profileKey } = model
  return [
    {
      id: profileKey,
      name: profileKey + ' · ' + modelId + ' · v' + configVersion,
      vision: { modelId, configVersion },
    },
  ]
}
function range(args: Data) {
  if (typeof args.startMs !== 'number' || typeof args.endMs !== 'number') return '全片'
  return args.startMs + ' – ' + args.endMs + ' 毫秒'
}
export function VideoSummary({ args }: { args: Data }) {
  const length =
    typeof args.endMs === 'number' && typeof args.startMs === 'number' ? args.endMs - args.startMs : undefined
  const interval = args.detailed ? 500 : 1000
  const limit = (interval * 32) / 1000
  const batches = length ? Math.ceil(length / (interval * 8)) : 4
  return (
    <>
      <p>问题 · {String(args.question)}</p>
      <p>
        节点 {String(args.nodeId)} · {range(args)} ·{' '}
        {length && length <= 250 ? '短区间取帧' : args.detailed ? '精细，每 0.5 秒采样' : '普通，每秒采样'}
      </p>
      <p>
        最多 {batches} 批采样和 {batches} 次视觉调用，每批最多 8 帧。
        {length ? '' : '超过 ' + limit + ' 秒请先指定起止时间。'}
      </p>
    </>
  )
}
export function VideoObservations({ result }: { result: Data }) {
  if (result.code === 'VIDEO_RANGE_REQUIRED')
    return <p>区间超出视频或采样上限，请指定有效起止时间。普通最多 32 秒，精细最多 16 秒。</p>
  const samples = Array.isArray(result.samples) ? result.samples : []
  const entries = Array.isArray(result.observed) ? result.observed : []
  return (
    <>
      <p>
        {String(result.question)} · {range(asRecord(result.requestedRange) ?? {})} ·{' '}
        {result.detailed ? '精细' : '普通'}
      </p>
      <p>
        已分析 {Number(result.sentFrames ?? 0)} 帧，跳过 {Number(result.repeatedFrames ?? 0)}{' '}
        个重复画面，空窗口 {Number(result.windowsWithoutFrames ?? 0)} 个。
      </p>
      {result.code === 'video_analysis_partial' ? <p>后续批次失败，以下仅含已完成的观察。</p> : null}
      {entries.map((value, index) => {
        const item = asRecord(value)
        return item ? (
          <p key={index}>
            <b>{range(item)}</b> · {String(item.text)}
          </p>
        ) : null
      })}
      <details>
        <summary>核对模型和时间证据</summary>
        <p>
          {String(result.profileKey)} · {String(result.modelId)} · v{String(result.configVersion)}
        </p>
        {samples.map((value, index) => {
          const item = asRecord(value)
          return item ? (
            <p key={index}>
              采样 {String(item.executionId)} · 计量 {String(item.usageId)}
            </p>
          ) : null
        })}
        {entries.map((value, index) => {
          const item = asRecord(value)
          const times = Array.isArray(item?.evidence)
            ? item.evidence.map((frame) => asRecord(frame)?.timestampMs)
            : []
          return (
            <p key={index}>
              调用 {String(item?.invocationId)} · 采样时间（毫秒） {times.join('、')}
            </p>
          )
        })}
      </details>
    </>
  )
}

export function VideoReview({ review, setReview }: { review: boolean; setReview: (value: boolean) => void }) {
  return (
    <label>
      允许在本次区间内额外补查一次（最多 1 秒，另计一次采样和一次视觉调用）
      <select
        data-testid="video-review"
        value={review ? 'yes' : 'no'}
        onChange={(e) => setReview(e.target.value === 'yes')}
      >
        <option value="no">不补查</option>
        <option value="yes">允许一次</option>
      </select>
    </label>
  )
}
