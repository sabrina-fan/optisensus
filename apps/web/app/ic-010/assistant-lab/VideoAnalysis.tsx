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
  if (typeof args.startMs !== 'number' || typeof args.endMs !== 'number') return '未指定区间'
  return args.startMs + ' – ' + args.endMs + ' 毫秒'
}

function baseBatches(length: number | undefined, detailed: boolean) {
  const span = (detailed ? 500 : 1000) * 8
  return length === undefined ? 4 : Math.min(4, Math.ceil(length / span))
}

export function VideoSummary({ args }: { args: Data }) {
  const length =
    typeof args.endMs === 'number' && typeof args.startMs === 'number' ? args.endMs - args.startMs : undefined
  const batches = baseBatches(length, args.detailed === true)
  return (
    <>
      <p>问题 · {String(args.question)}</p>
      <p>
        节点 {String(args.nodeId)} · {range(args)} ·{' '}
        {length !== undefined && length <= 250
          ? '短区间取帧'
          : args.detailed
            ? '精细，窗内每 0.5 秒采样'
            : '普通，窗内每秒采样'}
      </p>
      {length === undefined ? (
        <p>
          长片自动选取含首尾的四个窗口稀疏采样，无需手动分段。按切点划分镜头，结合关键帧分析动作。未采样时段无法判断。
        </p>
      ) : (
        <p>仅指定区间有时长上限，普通 32 秒，精细 16 秒。未采样时段无法判断。</p>
      )}
      <p>
        基础采样最多 {batches} 批，每批最多 8 帧，最多调用视觉模型 {batches} 次。
      </p>
      <p>仅参考同一对话中已授权的同版本转写片段，不会发起转写。</p>
    </>
  )
}

function rows(value: unknown) {
  return Array.isArray(value) ? value.map(asRecord).filter((item): item is Data => !!item) : []
}

function timestamps(values: unknown) {
  if (!Array.isArray(values)) return ''
  return values.filter((t: unknown) => typeof t === 'number' && Number.isSafeInteger(t) && t >= 0).join('、')
}

function Evidence({ entry }: { entry: Data }) {
  const times = timestamps(rows(entry.evidence).map((frame) => frame.timestampMs))
  return (
    <p>
      <b>窗口 {range(entry)}</b>
      <br />
      {times ? '采样时间（毫秒） ' + times : '回执未列出采样时间'}
      <br />
      {String(entry.text)}
    </p>
  )
}

function reviewNote(result: Data) {
  if (result.reviewEnabled !== true) return '未授权'
  const request = asRecord(result.requestedRange)
  if (
    typeof request?.startMs === 'number' &&
    typeof request.endMs === 'number' &&
    Array.isArray(result.samples)
  ) {
    const count = baseBatches(request.endMs - request.startMs, result.detailed === true)
    // 补查在基础批次后执行，观察按时间排序，不能把列表末项当成补查窗口。
    if (count > 0 && result.samples.length === count + 1) return '已授权，采样回执含 1 批补查'
  }
  return '已授权，最多一次'
}

function Sampling({ result, completed }: { result: Data; completed: number }) {
  const cuts = timestamps(result.cutTimesMs)
  return (
    <>
      <p>
        {result.sparse === true ? '长片稀疏采样 · ' : null}
        {Array.isArray(result.samples) ? '采样回执 ' + result.samples.length + ' 批 · ' : null}
        已完成视觉观察 {completed} 批
      </p>
      <p>
        已分析 {Number(result.sentFrames ?? 0)} 帧，跳过 {Number(result.repeatedFrames ?? 0)}{' '}
        个重复画面，空窗口 {Number(result.windowsWithoutFrames ?? 0)} 个。
      </p>
      {typeof result.reviewEnabled === 'boolean' ? <p>动作补查 · {reviewNote(result)}</p> : null}
      {cuts ? <p>候选切点（毫秒） {cuts}。切点仅供参考。</p> : null}
      <p>只依据列出的采样画面，未采样时段无法判断。已有转写仅作参考。</p>
    </>
  )
}

export function VideoObservations({ result }: { result: Data }) {
  if (result.code === 'VIDEO_RANGE_REQUIRED')
    return <p>请求区间超出视频范围。仅显式指定的区间受时长限制，普通最多 32 秒，精细最多 16 秒。</p>
  const samples = rows(result.samples)
  const entries = rows(result.observed)
  const repeats = timestamps(rows(result.repeats).map((item) => item.timestampMs))
  return (
    <>
      <p>
        {String(result.question)} · 请求范围 {range(asRecord(result.requestedRange) ?? {})} ·{' '}
        {result.detailed ? '精细' : '普通'}
      </p>
      {result.code === 'video_analysis_partial' ? (
        <p>
          <b>后续批次失败，以下仅含已完成的观察。</b>
        </p>
      ) : null}
      <Sampling result={result} completed={entries.length} />
      {entries.map((entry, index) => (
        <Evidence key={index} entry={entry} />
      ))}
      <details>
        <summary>核对模型和时间证据</summary>
        <p>
          {String(result.profileKey)} · {String(result.modelId)} · v{String(result.configVersion)}
        </p>
        {repeats ? <p>重复帧时间（毫秒） {repeats}</p> : null}
        {samples.map((item, index) => (
          <p key={index}>
            采样 {String(item.executionId)} · 计量 {String(item.usageId)}
          </p>
        ))}
        {entries.map((item, index) => (
          <p key={index}>
            窗口 {range(item)} · 调用 {String(item.invocationId)}
          </p>
        ))}
      </details>
    </>
  )
}

export function VideoReview({ review, setReview }: { review: boolean; setReview: (value: boolean) => void }) {
  return (
    <label>
      动作补查（最多 1 秒）
      <select
        data-testid="video-review"
        value={review ? 'yes' : 'no'}
        onChange={(e) => setReview(e.target.value === 'yes')}
      >
        <option value="no">不补查</option>
        <option value="yes">允许一次</option>
      </select>
      <span>仅在本次窗口内加密取帧，若补查，另计 1 批采样和最多 1 次视觉调用。</span>
    </label>
  )
}
