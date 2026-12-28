'use client'

import { GenerationResult } from './GenerationResult.tsx'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { SegmentGenerationCard } from './GenerationSegmentCard.tsx'
import styles from './narration.module.css'
import { useNarrationGeneration, type NarrationGenerationState } from './use-narration-generation.ts'

type NarrationGenerationPanelProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: (background?: boolean) => Promise<void> | void
}

function ReadonlyNote({ canWrite }: { canWrite: boolean }) {
  if (canWrite) return null
  return (
    <p className={styles.readonlyNote} data-testid="narration-generation-readonly">
      当前账号为只读成员：可查看各段生成状态、供应商任务号、成片版本与替换历史，可预览重做消耗和下载当前成片，不能提交、查单、替换或停止。
    </p>
  )
}

function PolicyNote() {
  return (
    <div className={styles.sectionBlock} data-testid="narration-generation-policy">
      <p className={styles.selectedLine}>
        口播首段按 720p 标准生成，后续段按 480p 样片生成并引用第一段尾帧；带看各段
        480p，按路线顺序提交并保持同服装或换装连续性。
      </p>
      <p className={styles.metaText}>
        提交前由服务端校验账号、素材、模型授权与配置版本、预算与参数；每段保存供应商任务号与生成记录，支持原授权查单、丢回执恢复与单段替换。停止后不再派发下一段，超时不会自动换账号，失效参考必须重新复核确认。单段重做会先预览新增消耗与旧/新成片版本关系，确认后才提交并只替换指定分段，失败保留旧片且不把历史成片标为当前版本。
      </p>
    </div>
  )
}

function PanelIntro() {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>统一生成编排（口播 / 带看）</h2>
        <p className={styles.metaText}>
          统一编排器按口播或带看路线逐段提交模型网关，记录供应商任务号、生成记录、版本与引用，支持查单、停止和单段替换。不依赖网页或
          Agent 即可完成生成。
        </p>
      </div>
    </div>
  )
}

function panelStatusText(data: NarrationGenerationState['data'], loading: boolean): string {
  if (!data) return loading ? '正在加载生成状态…' : '尚未加载生成状态'
  const state = data.stopped
    ? data.activeAttemptId
      ? '已停止后续提交，原单仍待确认'
      : '已停止'
    : data.activeAttemptId !== null
      ? '生成进行中'
      : '可编排提交'
  return `${state} · 任务 v${data.taskVersion}`
}

function panelSummaryText(data: NarrationGenerationState['data']): string {
  if (!data) return '加载后显示当前任务版本、停止状态与已记录的生成任务。'
  const count = `已记录 ${data.attempts.length} 条生成记录`
  if (data.stopped) return `停止原因：${data.stopReason ?? '用户停止'} · ${count}`
  if (data.activeAttemptId !== null) return `进行中记录：${data.activeAttemptId} · ${count}`
  return `当前没有进行中的生成记录 · ${count}`
}

function statusBadgeClass(stopped: boolean, active: string | null): string | undefined {
  if (stopped) return styles.dangerBadge
  if (active !== null) return styles.badge
  return styles.okBadge
}

function PanelStatus({
  data,
  stopped,
  active,
  statusText,
}: {
  data: NarrationGenerationState['data']
  stopped: boolean
  active: string | null
  statusText: string
}) {
  return (
    <>
      <div className={styles.subHead}>
        <h3>生成状态</h3>
        <span
          className={statusBadgeClass(stopped, active)}
          role="status"
          data-testid="narration-generation-status"
          data-stopped={stopped ? 'true' : 'false'}
          data-active-attempt-id={active ?? ''}
        >
          {statusText}
        </span>
      </div>
      <p className={styles.metaText} data-testid="narration-generation-summary">
        {panelSummaryText(data)}
      </p>
    </>
  )
}

function reloadDisabled(props: NarrationGenerationPanelProps, generation: NarrationGenerationState) {
  return props.busy || generation.action !== null || generation.loading
}

function stopFieldsDisabled(
  props: NarrationGenerationPanelProps,
  generation: NarrationGenerationState,
  stopped: boolean,
) {
  return !props.canWrite || props.busy || generation.action !== null || stopped || !props.currentTask
}

function stopButtonDisabled(
  props: NarrationGenerationPanelProps,
  generation: NarrationGenerationState,
  stopped: boolean,
  data: NarrationGenerationState['data'],
) {
  return stopFieldsDisabled(props, generation, stopped) || !data
}

function PanelControls({
  panelProps,
  generation,
  stopped,
  data,
}: {
  panelProps: NarrationGenerationPanelProps
  generation: NarrationGenerationState
  stopped: boolean
  data: NarrationGenerationState['data']
}) {
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-generation-reload"
        disabled={reloadDisabled(panelProps, generation)}
        onClick={generation.reload}
      >
        {generation.loading ? '刷新中…' : '刷新生成状态'}
      </button>
      <input
        className={styles.input}
        type="text"
        data-testid="narration-generation-stop-reason"
        aria-label="停止原因"
        placeholder="停止原因（可选）"
        maxLength={256}
        value={generation.stopReason}
        disabled={stopFieldsDisabled(panelProps, generation, stopped)}
        onChange={(event) => generation.setStopReason(event.target.value)}
      />
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-generation-stop"
        disabled={stopButtonDisabled(panelProps, generation, stopped, data)}
        onClick={generation.stop}
      >
        停止生成
      </button>
    </div>
  )
}

function PanelNotices({
  generation,
  data,
}: {
  generation: NarrationGenerationState
  data: NarrationGenerationState['data']
}) {
  return (
    <>
      {generation.notice ? (
        <p
          className={generation.notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
          role="status"
          data-testid="narration-generation-notice"
          data-tone={generation.notice.tone}
        >
          {generation.notice.text}
        </p>
      ) : null}
      {generation.loading && !data ? (
        <p className={styles.metaText} data-testid="narration-generation-loading">
          正在加载生成编排状态…
        </p>
      ) : null}
      {generation.error ? (
        <p className={styles.noticeError} data-testid="narration-generation-load-error">
          {generation.error}
        </p>
      ) : null}
    </>
  )
}

function GenerationBody({
  task,
  data,
  generation,
  canWrite,
  working,
}: {
  task: JmTask
  data: NarrationGenerationState['data']
  generation: NarrationGenerationState
  canWrite: boolean
  working: boolean
}) {
  if (task.segments.length === 0) {
    return (
      <p className={styles.metaText} data-testid="narration-generation-no-segments">
        当前任务尚无分段，请先规划或保存分段后再编排生成。
      </p>
    )
  }
  if (!data) {
    return (
      <p className={styles.metaText} data-testid="narration-generation-empty">
        尚未加载生成记录，请刷新生成状态。
      </p>
    )
  }
  return (
    <ul className={styles.segmentList}>
      {task.segments.map((segment, position) => {
        const segmentIndex =
          typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : position + 1
        return (
          <SegmentGenerationCard
            key={segmentIndex}
            task={task}
            position={position}
            segmentIndex={segmentIndex}
            segmentText={typeof segment.text === 'string' ? segment.text : ''}
            data={data}
            generation={generation}
            canWrite={canWrite}
            working={working}
          />
        )
      })}
    </ul>
  )
}

export function NarrationGenerationPanel(props: NarrationGenerationPanelProps) {
  const generation = useNarrationGeneration({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    currentTask: props.currentTask,
    canWrite: props.canWrite,
    busy: props.busy,
    onChanged: props.onChanged,
  })
  const data = generation.data
  const working = props.busy || generation.action !== null
  const stopped = data?.stopped === true
  const active = data?.activeAttemptId ?? null
  return (
    <div
      className={styles.panel}
      data-testid="narration-generation-panel"
      data-can-write={props.canWrite ? 'true' : 'false'}
      data-stopped={stopped ? 'true' : 'false'}
      data-task-version={data?.taskVersion ?? ''}
    >
      <PanelIntro />
      <ReadonlyNote canWrite={props.canWrite} />
      <PolicyNote />
      <PanelStatus
        data={data}
        stopped={stopped}
        active={active}
        statusText={panelStatusText(data, generation.loading)}
      />
      <PanelControls panelProps={props} generation={generation} stopped={stopped} data={data} />
      <PanelNotices generation={generation} data={data} />
      <GenerationResult workspaceId={props.workspaceId} projectId={props.projectId} data={data} />
      {props.currentTask ? (
        <GenerationBody
          task={props.currentTask}
          data={data}
          generation={generation}
          canWrite={props.canWrite}
          working={working}
        />
      ) : (
        <p className={styles.metaText} data-testid="narration-generation-empty">
          请先保存或选择口播/带看任务，再编排各段生成。
        </p>
      )}
    </div>
  )
}
