import { useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { positive } from '../../../lib/hypit-media.ts'
import { Select, useChoices } from './MediaChoices.tsx'
import type { Data, useMediaChat } from './use-media-chat.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { AssistantGrant } from './assistant-types.ts'
import { mediaTool } from './media-tools.ts'
import styles from './Hypit.module.css'

export type HypitScope = {
  workspaceId: string
  canvas: CanvasProject
  grant: AssistantGrant
  profileKey: string
  canWrite: boolean
}
type Props = { scope: HypitScope; state: ReturnType<typeof useMediaChat>; args: Data }
function milliseconds(value: unknown) {
  if (typeof value !== 'number' || value < 0) return NaN
  const ms = Math.round(value * 1000)
  return Number.isSafeInteger(ms) && ms / 1000 === value ? ms : NaN
}
function cutSpec(args: Data) {
  const start = milliseconds(args.startSec)
  const end = milliseconds(args.endSec)
  if (!(end - start >= 500)) return
  return { jobs: 1, pages: 1, summary: start + ' – ' + end + ' 毫秒 · MP4' }
}
function seconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
function sampling({ startSec = 0, endSec, everyFrame = false, everySec }: Data) {
  if (!seconds(startSec) || typeof everyFrame !== 'boolean') return
  if (endSec !== undefined && (!seconds(endSec) || endSec <= startSec)) return
  if (everyFrame && everySec !== undefined) return
  return cadence(startSec, endSec, everyFrame, everySec)
}
function cadence(startSec: number, endSec: number | undefined, everyFrame: boolean, everySec: unknown) {
  const interval = everySec === undefined ? 1 : everySec
  if (!seconds(interval) || interval < 0.05) return
  return {
    everyFrame,
    label:
      startSec +
      ' 秒至 ' +
      (endSec === undefined ? '片尾' : endSec + ' 秒') +
      ' · ' +
      (everyFrame ? '逐帧' : '每 ' + interval + ' 秒'),
  }
}
function gridSize({ frames = 12, columns = 4, rows = 3 }: Data) {
  if (positive(frames, 200) && positive(columns, 10) && positive(rows, 10)) return { frames, columns, rows }
  return undefined
}
function dimensions(args: Data) {
  const { cell = 240, labelTime = true } = args
  const grid = gridSize(args)
  if (!grid || !positive(cell, 1080) || cell < 120 || typeof labelTime !== 'boolean') return
  return { ...grid, cell, labelTime }
}
function tileSpec(args: Data) {
  const grid = dimensions(args)
  const clock = sampling(args)
  if (!grid || !clock) return
  const { frames, columns, rows, cell, labelTime } = grid
  return {
    jobs: clock.everyFrame ? frames + 1 : frames * 2,
    pages: Math.ceil(frames / (columns * rows)),
    summary:
      clock.label +
      ' · 最多 ' +
      frames +
      ' 帧 · ' +
      columns +
      ' 列 × ' +
      rows +
      ' 行 · 格宽 ' +
      cell +
      ' px · ' +
      (labelTime ? '显示时间' : '无时间标签'),
  }
}

function proposal({ scope, state, args }: Props) {
  const result = asRecord(state.last?.tool?.result)
  const node = authorizedVideo(scope, args)
  if (!node) return
  const permission = 'hypit_media_' + String(args.action)
  if (!scope.grant.allowedTools.includes(permission)) return
  const spec = args.action === 'cut' ? cutSpec(args) : tileSpec(args)
  if (!spec || result?.maxJobs !== spec.jobs || result.maxPages !== spec.pages) return
  return { ...spec, title: node.title, tool: mediaTool(permission) }
}
function useDecision(props: Props) {
  const { scope, state } = props
  const spec = proposal(props)
  const { projects, error } = useChoices(scope.workspaceId, spec?.tool, props.args)
  const [selected, select] = useState('')
  const retry = state.cursor?.decision
  const projectId = retry ? retry.body.projectId : selected
  const project = projects.find((p) => p.id === projectId)
  const expectedVersion = state.last?.canvasVersion
  const turnKey = state.cursor?.key
  const body = { turnKey, expectedVersion, projectId, confirmedJobs: spec?.jobs }
  const valid = !retry || matches(retry.body, body)
  const disabled = !scope.canWrite || state.running
  const stale = expectedVersion !== scope.canvas.version
  return { body, spec, project, projects, error, selected, select, retry, valid, disabled, stale }
}
type Values = ReturnType<typeof useDecision>
function Description({ values: { spec, retry, body } }: { values: Values }) {
  return (
    <>
      <strong>
        {spec?.tool?.label ?? '视频操作'} · {retry ? '等待核对' : '等待确认'}
      </strong>
      {spec ? (
        <>
          <p>
            {spec.title} · 画布 v{body.expectedVersion}
          </p>
          <div className={styles.details}>
            <p>{spec.summary}</p>
            <p>{spec.tool?.effect}</p>
            <strong>
              最多 {spec.pages} 页 · 最多 {spec.jobs} 笔媒体作业
            </strong>
          </div>
          <p>按实际作业计量。结果临时保存，仅限授权内取回，不入库、不修改画布。</p>
        </>
      ) : (
        <p role="alert">视频授权、参数或作业上限不匹配，已停止执行。</p>
      )}
    </>
  )
}
function Confirm({ values: v, state }: { values: Values; state: Props['state'] }) {
  const disabled = v.disabled || v.stale || !v.valid || !v.project || !v.spec
  return (
    <button
      className={styles.primary}
      disabled={disabled}
      data-testid={v.retry ? 'media-recover' : 'media-confirm'}
      onClick={() => state.decide({ action: 'confirm', body: v.body })}
    >
      {v.retry ? '核对原单' : '确认' + (v.spec?.tool?.label ?? '操作')}
    </button>
  )
}
function Actions({ values: v, state }: { values: Values; state: Props['state'] }) {
  const reject = () => state.decide({ action: 'reject', body: { turnKey: v.body.turnKey } })
  return (
    <div className={styles.actions}>
      {v.retry?.action !== 'reject' && <Confirm values={v} state={state} />}
      {v.retry?.action !== 'confirm' && (
        <button
          disabled={v.disabled}
          onClick={reject}
          data-testid={v.retry ? 'media-recover' : 'media-reject'}
        >
          {v.retry ? '重试拒绝' : '拒绝本次操作'}
        </button>
      )}
    </div>
  )
}
export function HypitApproval(props: Props) {
  const v = useDecision(props)
  return (
    <div className={styles.card} data-testid="media-approval">
      <Description values={v} />
      {v.retry ? (
        <p>原项目 · {v.project?.name ?? '请核对项目授权'}</p>
      ) : (
        <Select
          label="素材所属或引用项目"
          choices={v.projects}
          testId="media-project"
          value={v.selected}
          onChange={v.select}
        />
      )}
      {v.error && <p role="alert">{v.error}</p>}
      {v.stale && <p role="alert">画布已变化，请重新提问。</p>}
      {v.retry?.action === 'confirm' && !v.valid && <p role="alert">原确认内容不匹配，无法恢复。</p>}
      <Actions values={v} state={props.state} />
    </div>
  )
}
function authorizedVideo(scope: HypitScope, args: Data) {
  const node = scope.canvas.document.nodes.find((n) => n.id === args.nodeId)
  if (
    node?.type !== 'video' ||
    node.metadata.status !== 'success' ||
    !scope.grant.allowedNodeIds.includes(node.id)
  )
    return
  return node
}
function matches(saved: Data, body: Data) {
  return (
    Object.keys(saved).length === 4 &&
    saved.expectedVersion === body.expectedVersion &&
    saved.confirmedJobs === body.confirmedJobs
  )
}
