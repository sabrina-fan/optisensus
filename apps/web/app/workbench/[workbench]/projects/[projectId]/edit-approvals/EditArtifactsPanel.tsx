'use client'

import {
  artifactSummary,
  editTimestamp,
  verificationLabel,
} from '../../../../../../lib/edit-approval-model.ts'
import type { EditRenderArtifact } from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function ArtifactVideo({ kind, artifact }: { kind: 'sample' | 'final'; artifact: EditRenderArtifact }) {
  const testId = kind === 'sample' ? 'edit-sample-video' : 'edit-final-video'
  if (!artifact.playback) {
    return (
      <p className={styles.warning} data-testid={`${testId}-no-playback`}>
        播放授权暂不可用，请刷新后重试。
      </p>
    )
  }
  return (
    <div className={styles.videoFrame}>
      <video
        key={`${artifact.renderId}:${artifact.playback.expiresAt}`}
        className={styles.video}
        data-testid={testId}
        data-render-id={artifact.renderId}
        data-output-sha256={artifact.outputSha256}
        src={artifact.playback.url}
        controls
        playsInline
        preload="metadata"
      />
    </div>
  )
}

function ArtifactFacts({ kind, artifact }: { kind: 'sample' | 'final'; artifact: EditRenderArtifact }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>输出</dt>
        <dd>{artifactSummary(artifact)}</dd>
      </div>
      <div>
        <dt>输出 SHA-256</dt>
        <dd>
          <code data-testid={`edit-${kind}-output-sha256`}>{artifact.outputSha256}</code>
        </dd>
      </div>
      <div>
        <dt>核对</dt>
        <dd data-testid={`edit-${kind}-verification`} data-ok={String(artifact.verification.ok)}>
          {verificationLabel(artifact.verification)}
        </dd>
      </div>
      <div>
        <dt>渲染记录</dt>
        <dd>
          {artifact.renderId} · 版本 v{artifact.flowVersion} · {editTimestamp(artifact.createdAt)}
        </dd>
      </div>
      <div>
        <dt>审核追溯</dt>
        <dd data-testid={`edit-${kind}-trace`}>
          {artifact.approvalId ? `确认记录 ${artifact.approvalId}` : '样片尚未绑定成片确认'}
          {artifact.approvedByUserId ? ` · 审核人 ${artifact.approvedByUserId}` : ''}
        </dd>
      </div>
    </dl>
  )
}

function SubtitleDownload({ title, text }: { title: string; text: string }) {
  if (!text) return <p className={styles.note}>{title}没有字幕。</p>
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-subrip;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = title + '.srt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div className={styles.actions}>
      <button type="button" className="os-button os-button--ghost" onClick={download}>
        下载{title}字幕 SRT
      </button>
      <span className={styles.hint}>从{title}起点计时</span>
    </div>
  )
}
function ArtifactBlock({
  kind,
  title,
  artifact,
}: {
  kind: 'sample' | 'final'
  title: string
  artifact: EditRenderArtifact
}) {
  return (
    <article
      className={styles.artifactBlock}
      data-testid={`edit-${kind}-artifact`}
      data-render-id={artifact.renderId}
      data-output-sha256={artifact.outputSha256}
      data-flow-version={String(artifact.flowVersion)}
      data-approval-id={artifact.approvalId ?? ''}
      data-approved-by={artifact.approvedByUserId ?? ''}
    >
      <h3>{title}</h3>
      <ArtifactVideo kind={kind} artifact={artifact} />
      {artifact.subtitleSrt !== undefined && <SubtitleDownload title={title} text={artifact.subtitleSrt} />}
      <ArtifactFacts kind={kind} artifact={artifact} />
    </article>
  )
}

export function EditArtifactsPanel({
  sample,
  final,
}: {
  sample: EditRenderArtifact | null
  final: EditRenderArtifact | null
}) {
  return (
    <section className={styles.panel} data-testid="edit-artifacts-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>渲染与成片</p>
          <h2>样片与成片</h2>
        </div>
        <span className={styles.badge}>{final ? '成片已生成' : sample ? '样片待确认' : '待生成样片'}</span>
      </div>
      {!sample && !final ? (
        <p className={styles.note} data-testid="edit-artifacts-empty">
          尚未生成样片。确认画面截图后将按锁定的动画快照渲染约 10 秒样片并核对 17 项结果。
        </p>
      ) : null}
      {sample ? <ArtifactBlock kind="sample" title="样片" artifact={sample} /> : null}
      {final ? <ArtifactBlock kind="final" title="成片" artifact={final} /> : null}
    </section>
  )
}
