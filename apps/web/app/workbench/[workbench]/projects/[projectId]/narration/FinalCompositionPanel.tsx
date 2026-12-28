'use client'

import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type {
  JmFinalCompositionPolicy,
  JmFinalCompositionSegmentView,
  JmFinalCompositionsState,
} from '../../../../../../lib/jm-final-types.ts'
import type { JmSegmentReviewState } from '../../../../../../lib/jm-review-types.ts'
import { FinalCompositionCard } from './FinalCompositionCard.tsx'
import { STATE_LABELS, TASK_STATUS_LABELS } from './segment-review-format.ts'
import styles from './final-composition.module.css'
import {
  useFinalComposition,
  type FinalCompositionNotice,
  type FinalCompositionState,
} from './use-final-composition.ts'

const FALLBACK_LIMITATIONS = [
  '按段落顺序合成，首段宽度达到 720 像素时输出 720×1280，否则输出 480×854 · 24fps · AAC 44.1kHz',
  '未通过复核或人工确认的分段不会参与合成',
  '历史版本保留并保留片段来源可追溯',
]

function PanelHeading() {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>成片合成与保存</p>
        <h2>视频合成、预览与下载</h2>
        <p className={styles.metaText}>
          在服务端按当前段落顺序合成成片并校验时长与编码，成片写入项目资产并归档；换片后旧成片自动标记为历史版本。
        </p>
      </div>
    </div>
  )
}

function ReadonlyNote({ canWrite }: { canWrite: boolean }) {
  if (canWrite) return null
  return (
    <p className={styles.readonlyNote} data-testid="final-composition-readonly">
      当前账号为只读成员：可查看成片、预览与下载，不能确认许可或发起新的合成。
    </p>
  )
}

function fallbackPolicy(): JmFinalCompositionPolicy {
  return {
    composition: {
      width: 720,
      height: 1280,
      fps: 24,
      videoCodec: 'h264',
      pixelFormat: 'yuv420p',
      audioCodec: 'aac',
      audioChannels: 1,
      audioSampleRate: 44100,
    },
    billing: {
      submitsToJimeng: false,
      consumesCredits: false,
      note: '服务端本地合成，不提交即梦、不消耗积分。',
    },
    license: {
      provider: 'jimeng',
      officialWatermarkFreeRequired: true,
      watermarkEraseDefault: false,
      watermarkEraseEnabled: false,
      note: '保留原片标识，不擦除水印。授权选项以当前任务为准。',
    },
    limitations: FALLBACK_LIMITATIONS,
  }
}

function PolicyBox({ data }: { data: JmFinalCompositionsState | null }) {
  const policy = data?.policy ?? fallbackPolicy()
  return (
    <div className={styles.policyBox} data-testid="final-composition-policy">
      <p data-testid="final-policy-billing">计费：{policy.billing.note}</p>
      <p data-testid="final-policy-license">许可：{policy.license.note}</p>
      <div>
        <span>限制条件：</span>
        <ul data-testid="final-policy-limitations">
          {policy.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function NoticeLine({ notice }: { notice: FinalCompositionNotice | null }) {
  if (!notice) return null
  return (
    <div
      className={notice.tone === 'error' ? styles.noticeError : styles.noticeOk}
      data-testid="final-composition-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      <span>{notice.text}</span>
      {notice.hint ? <span data-testid="final-composition-error-hint">{notice.hint}</span> : null}
    </div>
  )
}

function PanelAlerts({ final }: { final: FinalCompositionState }) {
  return (
    <>
      {final.loading && !final.data ? (
        <p className={styles.metaText} data-testid="final-composition-loading">
          正在加载成片状态…
        </p>
      ) : null}
      {final.error ? (
        <div className={styles.noticeError} data-testid="final-composition-load-error" role="alert">
          <span>{final.error}</span>
          <button className={styles.smallButton} type="button" onClick={final.reload}>
            重试
          </button>
        </div>
      ) : null}
      <NoticeLine notice={final.notice} />
    </>
  )
}

function GateSummary({ data }: { data: JmFinalCompositionsState }) {
  return (
    <section
      className={data.ready ? styles.gateReady : styles.gateBlocked}
      data-testid="final-composition-gate"
      data-ready={data.ready ? 'true' : 'false'}
      data-task-status={data.taskStatus}
    >
      <div className={styles.gateHead}>
        <h3>成片合成放行状态</h3>
        <span className={styles.badge}>{TASK_STATUS_LABELS[data.taskStatus]}</span>
      </div>
      {data.ready ? (
        <p data-testid="final-composition-ready">
          全部片段已通过复核或人工确认，可以合成当前成片；失败不会替换已有成片。
        </p>
      ) : (
        <div data-testid="final-composition-blocked">
          <p>以下分段未就绪，不会合成新成片：</p>
          <ul>
            {data.blockers.map((blocker, blockerIndex) => (
              <li
                key={`${blocker.code}-${blocker.segmentIndex ?? 'task'}-${blockerIndex}`}
                data-testid={`final-composition-blocker-${blockerIndex}`}
              >
                {blocker.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function segmentLine(segment: JmFinalCompositionSegmentView): string {
  const label = STATE_LABELS[segment.state as JmSegmentReviewState] ?? segment.state
  const version = segment.activeVersionId ? `当前 v${segment.versionNumber ?? '?'}` : '尚无视频'
  return `第${segment.index + 1}段 · ${version} · ${label}`
}

function SegmentOverview({ segments }: { segments: JmFinalCompositionSegmentView[] }) {
  if (segments.length === 0) return null
  return (
    <div data-testid="final-segment-overview">
      <p className={styles.metaText}>当前分段（按顺序合成）：</p>
      <ul className={styles.segmentList}>
        {segments.map((segment) => (
          <li
            key={segment.index}
            className={styles.segmentRow}
            data-testid={`final-segment-${segment.index}`}
            data-state={segment.state}
            data-active-version-id={segment.activeVersionId ?? ''}
          >
            {segmentLine(segment)}
          </li>
        ))}
      </ul>
    </div>
  )
}

type ComposeBoxProps = {
  data: JmFinalCompositionsState
  canWrite: boolean
  working: boolean
  action: string | null
  authorization: FinalCompositionState['authorization']
  onLicenseChange: (value: FinalCompositionState['authorization']) => void
  onCompose: () => void
}

function ComposeBox(props: ComposeBoxProps) {
  const { data } = props
  const disabled = !props.canWrite || props.working || !data.ready
  return (
    <div className={styles.composeBox} data-testid="final-compose-box">
      {data.policy.license.preserveOriginalAllowed && (
        <label className={styles.licenseRow}>
          <input
            type="checkbox"
            data-testid="final-preserve-confirm"
            checked={props.authorization === 'preserve'}
            disabled={disabled}
            onChange={(e) => props.onLicenseChange(e.target.checked ? 'preserve' : null)}
          />
          <span>我有权使用当前素材，按原样合成并保留原片标识（包括可能存在的 AI 水印）。</span>
        </label>
      )}
      <label className={styles.licenseRow}>
        <input
          type="checkbox"
          data-testid="final-license-confirm"
          checked={props.authorization === 'official'}
          disabled={disabled}
          onChange={(event) => props.onLicenseChange(event.target.checked ? 'official' : null)}
        />
        <span>我有权使用当前素材，且已获得即梦官方无水印授权。</span>
      </label>
      <div className={styles.actionRow}>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="final-compose-button"
          disabled={!props.canWrite || !props.authorization || !data.ready || props.working}
          onClick={props.onCompose}
        >
          {props.action === 'compose' ? '正在合成成片…' : '合成并保存当前成片'}
        </button>
        <span className={styles.metaText}>
          {!data.ready
            ? '需全部片段通过复核或人工确认后才能合成。'
            : !props.authorization
              ? '请按实际情况选择一项授权声明。'
              : '按当前分段顺序合成，并写入项目资产与归档。'}
        </span>
      </div>
    </div>
  )
}

type PanelDataProps = {
  data: JmFinalCompositionsState
  panel: FinalCompositionPanelProps
  final: FinalCompositionState
  working: boolean
}

function PanelData({ data, panel, final, working }: PanelDataProps) {
  return (
    <>
      <GateSummary data={data} />
      <SegmentOverview segments={data.segments} />
      <ComposeBox
        data={data}
        canWrite={panel.canWrite}
        working={working}
        action={final.action}
        authorization={final.authorization}
        onLicenseChange={final.setAuthorization}
        onCompose={final.compose}
      />
      {data.compositions.length === 0 ? (
        <p className={styles.noticeBox} data-testid="final-composition-empty">
          还没有成片。待全部片段通过复核或人工确认后，确认素材使用授权并合成第一版成片。
        </p>
      ) : (
        <div className={styles.compositionList} data-testid="final-composition-list">
          {data.compositions.map((composition) => (
            <FinalCompositionCard
              key={composition.compositionId}
              composition={composition}
              action={final.action}
              preview={final.preview}
              onPreview={() => final.previewComposition(composition.compositionId)}
              onDownload={() =>
                final.downloadComposition(composition.compositionId, composition.output.fileName)
              }
            />
          ))}
        </div>
      )}
    </>
  )
}

type FinalCompositionPanelProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: () => void
}

function PanelBody({
  panel,
  final,
  working,
}: {
  panel: FinalCompositionPanelProps
  final: FinalCompositionState
  working: boolean
}) {
  return (
    <>
      <PolicyBox data={final.data} />
      <PanelAlerts final={final} />
      {final.data ? <PanelData data={final.data} panel={panel} final={final} working={working} /> : null}
    </>
  )
}

export function FinalCompositionPanel(props: FinalCompositionPanelProps) {
  const final = useFinalComposition({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    currentTask: props.currentTask,
    canWrite: props.canWrite,
    busy: props.busy,
    onChanged: props.onChanged,
  })
  const working = props.busy || final.action !== null
  return (
    <div
      className={styles.panel}
      data-testid="final-composition-panel"
      data-can-write={props.canWrite ? 'true' : 'false'}
      data-current-composition-id={final.data?.currentCompositionId ?? ''}
    >
      <PanelHeading />
      <ReadonlyNote canWrite={props.canWrite} />
      {props.currentTask ? (
        <PanelBody panel={props} final={final} working={working} />
      ) : (
        <p className={styles.metaText} data-testid="final-composition-needs-task">
          请先保存或选择任务，再合成和查看成片。
        </p>
      )}
    </div>
  )
}
