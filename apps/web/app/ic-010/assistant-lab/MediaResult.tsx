import { GenerationResult } from './GenerationResult.tsx'
import { VideoObservations } from './VideoAnalysis.tsx'
import { asRecord } from '../../../lib/identity-client.ts'
import type { Data, MediaTurn } from './use-media-chat.ts'
import { mediaTool } from './media-tools.ts'
import styles from './Media.module.css'

const messages: Record<string, string> = {
  partial: '部分成功，已停止',
  draft: '草稿待回填',
  rejected: '已拒绝，未执行媒体操作',
  cancelled: '任务已取消',
  failed: '处理失败',
  succeeded: '处理完成',
}
function items(value: unknown) {
  return Array.isArray(value) ? value.map(asRecord).filter((item): item is Data => !!item) : []
}
function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? value : '—'
}
function Transcript({ result }: { result: Data }) {
  return (
    <>
      <p>{text(result.text)}</p>
      <div className={styles.words}>
        {items(result.words).map((word, i) => (
          <span key={i}>
            {text(word.text)}
            <small>
              {word.timingGap ? '时间缺失' : text(word.beginMs) + ' – ' + text(word.endMs) + ' ms'}
            </small>
          </span>
        ))}
      </div>
    </>
  )
}
function Detail({ name, result }: { name: string; result: Data }) {
  switch (name) {
    case 'hypit_transcribe_video':
      return <Transcript result={result} />
    case 'popost_capture_depth':
      return <Depth result={result} />
    case 'hypit_media_inspect':
      return <Inspection result={result} />
    case 'popost_analyze_reference':
      return <Analysis result={result} />
    case 'popost_remake':
      return <p>复刻草案 v{text(result.version)} 已保存，请逐镜复核。</p>
    case 'popost_render':
      return <p>工程已渲染 · {text(result.ratio)}。请在下方变更列表确认添加工程节点。</p>
    case 'popost_get_project':
      return <Project result={result} />
    case 'hypit_build_svml':
      if (result.checkOnly !== true) return <p role="alert">工程检查回执异常。</p>
      return <p>工程校验通过，输出目标 {text(result.outputs)} 个。未渲染。</p>
    default:
      return null
  }
}
export function MediaResult({ turn, current }: { turn: MediaTurn; current: boolean }) {
  const result = asRecord(turn.tool?.result)
  const name = turn.tool?.name ?? ''
  if (!result || !name) return <p>{turn.reply}</p>
  if (result.status === 'awaiting_confirmation') return null
  const status = text(result.status)
  return (
    <div data-testid={current ? 'media-result' : undefined} className={styles.card} role="status">
      <strong>{resultTitle(name, status)}</strong>
      <ResultDetail name={name} result={result} />
      {status === 'failed' ? <p>错误代码 {text(result.code)}。本轮已结束，可调整后重新提问。</p> : null}
    </div>
  )
}

function Depth({ result }: { result: Data }) {
  return (
    <p>
      {asRecord(result.writeback)?.status === 'written'
        ? '深度视频和运动轨迹已写回画布 v' + text(asRecord(result.writeback)?.canvasVersion)
        : '深度任务已完成，请核对画布版本和写回状态。'}
    </p>
  )
}

function Inspection({ result }: { result: Data }) {
  return Array.isArray(result.candidates) ? (
    <p>
      切点（秒）{' '}
      {items(result.candidates)
        .map((c) => text(c.at))
        .join('、') || '未检测到'}
    </p>
  ) : (
    <p>
      {text(result.width)} × {text(result.height)} · {text(result.frameRate)} 帧/秒 · {text(result.duration)}{' '}
      秒 · {result.hasAudio ? '有音轨' : '无音轨'}
    </p>
  )
}

function Analysis({ result }: { result: Data }) {
  return (
    <>
      <p>
        共 {items(result.shots).length} 镜 · {result.analysisStatus === 'flagged' ? '待复核' : '分析完成'} ·{' '}
        {asRecord(result.sound)?.hasAudio ? '有音轨' : '无音轨'}
      </p>
      <ol>
        {items(result.shots).map((s, i) => (
          <li key={i}>
            {text(s.startFrame)} – {text(s.endFrame)} 帧 · {text(s.cameraLabel)}
          </li>
        ))}
      </ol>
    </>
  )
}

function Project({ result }: { result: Data }) {
  return (
    <>
      <p>
        {text(result.title)} · {text(result.ratio)} · {text(result.style)}
      </p>
      {items(result.scenes).map((s, i) => (
        <p key={i}>
          {text(s.heading)} · {text(s.seconds)} 秒 · {s.hasMedia ? '有画面' : '无画面'} ·{' '}
          {s.hasAudio ? '有音轨' : '无音轨'}
          <br />
          {text(s.body)}
        </p>
      ))}
    </>
  )
}

function resultTitle(name: string, status: string | number) {
  return (mediaTool(name)?.label ?? '媒体') + ' · ' + (messages[status] ?? '状态待核对')
}

function ResultDetail({ name, result }: { name: string; result: Data }) {
  if (
    mediaTool(name)?.generation &&
    (result.status === 'draft' || result.status === 'succeeded' || Array.isArray(result.orders))
  )
    return <GenerationResult result={result} />
  if (name === 'analyze_video' && ['succeeded', 'failed'].includes(String(result.status)))
    return <VideoObservations result={result} />
  return result.status === 'succeeded' ? <Detail name={name} result={result} /> : null
}
