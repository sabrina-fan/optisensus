'use client'

import {
  animationModeLabel,
  checkCount,
  formatByteSize,
  formatTimestamp,
  passedCheckCount,
  shortDigest,
  templateBadge,
  verificationChecksOf,
  verificationSummary,
} from '../../../../../../lib/animation-model.ts'
import type { AnimationRenderView } from '../../../../../../lib/animation-types.ts'
import { AnimationChecks } from './AnimationChecks.tsx'
import styles from './animation.module.css'
import renderStyles from './animation-render.module.css'

function RenderHeader({
  mode,
  render,
  busy,
  canWrite,
  onVerify,
}: {
  mode: 'preview' | 'final'
  render: AnimationRenderView | undefined
  busy: string | null
  canWrite: boolean
  onVerify: (render: AnimationRenderView) => void
}) {
  const label = animationModeLabel(mode)
  return (
    <div className={renderStyles.renderHeader}>
      <div>
        <h3>{label}渲染</h3>
      </div>
      <div className={styles.headActions}>
        <span className={styles.badge} data-testid={`animation-${mode}-badge`}>
          {render ? '已生成' : '待生成'}
        </span>
        {render ? (
          <button
            type="button"
            className="os-button os-button--ghost"
            disabled={!canWrite || busy !== null}
            data-testid="animation-verify-button"
            data-mode={mode}
            onClick={() => onVerify(render)}
          >
            {busy === `verify-${mode}` ? '核对中…' : '重新核对结果'}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function RenderVideo({ mode, render }: { mode: 'preview' | 'final'; render: AnimationRenderView }) {
  if (!render.playback) {
    return (
      <p className={styles.warning} data-testid={`animation-${mode}-no-playback`}>
        播放授权暂不可用，请刷新后重试。
      </p>
    )
  }
  return (
    <div className={renderStyles.videoFrame}>
      <video
        key={`${render.renderId}:${render.playback.expiresAt}`}
        className={renderStyles.video}
        data-testid={`animation-${mode}-video`}
        data-render-id={render.renderId}
        data-output-sha256={render.outputSha256}
        src={render.playback.url}
        controls
        playsInline
        preload="metadata"
      />
    </div>
  )
}

type ManifestFont = AnimationRenderView['manifest']['font']
type ManifestRuntime = AnimationRenderView['manifest']['sandbox']['runtime']

function sandboxClean(runtime: ManifestRuntime): boolean {
  return [runtime.scratchCleaned, runtime.stageCleaned, runtime.originalUnchanged].every(Boolean)
}

function fontStateOf(font: ManifestFont): string {
  if (!font) return '—'
  if (font.matched) return '匹配'
  if (font.fallback) return '回退'
  return '未确认'
}

function fontText(font: ManifestFont): string {
  const requested = font?.requested ?? '—'
  const license = font?.license ?? '—'
  return `${requested}（${license}，${fontStateOf(font)}）`
}

function ManifestFacts({ render }: { render: AnimationRenderView }) {
  const manifest = render.manifest
  const sandboxOk = sandboxClean(manifest.sandbox.runtime)
  return (
    <p className={renderStyles.manifestLine}>
      渲染清单 {passedCheckCount(manifest.checks)}/{checkCount(manifest.checks)} 项 · 配方版本{' '}
      {manifest.versions.recipe} · 模板 {manifest.versions.template} · 引擎 {manifest.versions.engine} · 沙箱{' '}
      {sandboxOk ? '已清理且输入不变' : '存在异常'} · 字体 {fontText(manifest.font)} · 许可{' '}
      {manifest.license.license.state}
    </p>
  )
}

type FrozenTemplateRef = { templateId: string; version: number }

function RenderFacts({ mode, render }: { mode: 'preview' | 'final'; render: AnimationRenderView }) {
  return (
    <dl className={renderStyles.renderFacts}>
      <div>
        <dt>输出文件</dt>
        <dd>
          {render.fileName} · {formatByteSize(render.outputBytes)} · {render.output.width}×
          {render.output.height} @ {render.output.fps}fps · {render.output.frames} 帧
        </dd>
      </div>
      <div>
        <dt>输出版本</dt>
        <dd>{render.outputVersionId}</dd>
      </div>
      <div>
        <dt>输出 SHA-256</dt>
        <dd>
          <code data-testid={`animation-${mode}-output-sha256`}>{render.outputSha256}</code>
        </dd>
      </div>
      <div>
        <dt>渲染配方摘要</dt>
        <dd>
          <code>{render.recipeDigest}</code>
        </dd>
      </div>
      <div>
        <dt>快照摘要</dt>
        <dd>
          <code>{render.snapshotDigest}</code>
        </dd>
      </div>
      <div>
        <dt>渲染记录</dt>
        <dd>
          {render.renderId} · {formatTimestamp(render.createdAt)}
        </dd>
      </div>
    </dl>
  )
}

function RenderVerification({
  mode,
  render,
  frozenTemplate,
}: {
  mode: 'preview' | 'final'
  render: AnimationRenderView
  frozenTemplate: FrozenTemplateRef
}) {
  const verification = render.verification
  const passed = passedCheckCount(verification.checks)
  const total = checkCount(verification.checks)
  return (
    <div
      className={verification.ok ? renderStyles.verifyBox : renderStyles.verifyBoxFail}
      data-testid={`animation-${mode}-verification`}
      data-ok={String(verification.ok)}
      data-mode={mode}
      data-render-id={render.renderId}
      data-output-sha256={render.outputSha256}
      data-output-bytes={render.outputBytes}
      data-output-version-id={render.outputVersionId}
      data-template-id={frozenTemplate.templateId}
      data-template-version={frozenTemplate.version}
      data-render-template-id={render.template.id}
      data-render-template-version={render.template.version}
      data-recipe-digest={render.recipeDigest}
      data-render-recipe-digest={render.recipeDigest}
      data-snapshot-digest={render.snapshotDigest}
      data-engine={render.manifest.engine}
      data-recipe-version={render.manifest.versions.recipe}
      data-failed={verification.failures.join(',')}
      data-check-count={total}
      data-passed-count={passed}
    >
      <div className={renderStyles.verifyHead}>
        <strong data-testid={`animation-${mode}-verification-summary`}>
          {verificationSummary(verification)}
        </strong>
        <span className={styles.hint}>清单模板 {templateBadge(render.manifest.template)}</span>
      </div>
      <details open={!verification.ok}>
        <summary>渲染清单与核对项</summary>
        <p className={renderStyles.renderMeta} data-testid={`animation-${mode}-meta`}>
          渲染 {shortDigest(render.renderId, 16)} · 模板 {render.template.id}@{render.template.version} · 引擎{' '}
          {render.manifest.engine} · 音频 {render.output.audio.mode}
        </p>
        <ManifestFacts render={render} />
        <RenderFacts mode={mode} render={render} />
        <AnimationChecks
          listTestId={`animation-${mode}-verification-checks`}
          itemTestId="animation-verification-check"
          checks={verificationChecksOf(verification)}
        />
      </details>
    </div>
  )
}

export function AnimationRenderPanel({
  mode,
  render,
  busy,
  canWrite,
  frozenTemplate,
  onVerify,
}: {
  mode: 'preview' | 'final'
  render: AnimationRenderView | undefined
  busy: string | null
  canWrite: boolean
  frozenTemplate: FrozenTemplateRef
  onVerify: (render: AnimationRenderView) => void
}) {
  const label = animationModeLabel(mode)
  return (
    <section
      className={renderStyles.renderPanel}
      data-testid={`animation-${mode}-panel`}
      data-mode={mode}
      data-has-render={String(render !== undefined)}
    >
      <RenderHeader mode={mode} render={render} busy={busy} canWrite={canWrite} onVerify={onVerify} />
      {render ? (
        <>
          <RenderVideo mode={mode} render={render} />
          <RenderVerification mode={mode} render={render} frozenTemplate={frozenTemplate} />
        </>
      ) : (
        <p className={styles.note} data-testid={`animation-${mode}-empty`}>
          尚未生成{label}渲染。
        </p>
      )}
    </section>
  )
}
