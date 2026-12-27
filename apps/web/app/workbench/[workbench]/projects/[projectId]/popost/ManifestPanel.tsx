'use client'

import {
  formatBytes,
  manifestFacts,
  renderKindLabel,
  renderStatusLabel,
  shortDigest,
  voiceSourceLabel,
} from '../../../../../../lib/popost-model.ts'
import type { PopostRender } from '../../../../../../lib/popost-types.ts'
import styles from './popost.module.css'

function SceneList({ render }: { render: PopostRender }) {
  const facts = manifestFacts(render.manifest)
  if (facts.scenes.length === 0) {
    return <p className={styles.small}>该记录尚未生成场景清单。</p>
  }
  return (
    <ol className={styles.manifestScenes} data-testid="popost-manifest-scenes">
      {facts.scenes.map((scene) => (
        <li
          key={scene.id}
          className={styles.manifestScene}
          data-testid="popost-manifest-scene"
          data-id={scene.id}
          data-frames={scene.frames}
          data-seconds={scene.seconds}
          data-voice-source={scene.voiceSource}
        >
          <div className={styles.manifestSceneHead}>
            <strong>
              {scene.id} · {scene.heading}
            </strong>
            <span className={styles.badgeMuted}>
              {scene.frames} 帧 · {scene.seconds}s
            </span>
          </div>
          <p className={styles.small}>
            旁白来源：{voiceSourceLabel(scene.voiceSource)}
            {scene.audioText ? ` · 合成文本：${scene.audioText}` : ''}
          </p>
          {scene.timing && <p className={styles.small}>{scene.timing}</p>}
          <p className={styles.small}>
            字体：{scene.font}（{scene.license}）· 实际渲染：{scene.renderedFonts}
          </p>
        </li>
      ))}
    </ol>
  )
}

type FactRow = { label: string; value: string; testId?: string; title?: string }
type Facts = ReturnType<typeof manifestFacts>

function formatRows(render: PopostRender, facts: Facts): FactRow[] {
  return [
    {
      label: '清单格式',
      value: `${facts.format} · ${renderKindLabel(render.kind)}`,
      testId: 'popost-fact-format',
    },
    {
      label: '引擎',
      value: `${facts.engine}（${facts.engine === 'self' ? '自研' : '内部许可适配'}）`,
      testId: 'popost-fact-engine',
    },
    { label: '名称', value: facts.name, testId: 'popost-fact-name' },
    { label: '画布', value: `${facts.width} × ${facts.height} @ ${facts.fps}fps` },
    {
      label: '时长与帧数',
      value: `${facts.durationSeconds} 秒 · ${facts.frames} 帧`,
      testId: 'popost-fact-duration',
    },
    { label: '模板', value: facts.template },
    {
      label: '核验',
      value: facts.checksOk ? '全部检查项通过' : '存在未通过检查项',
      testId: 'popost-fact-checks',
    },
    { label: '字体', value: facts.fonts.join('；') || '—', testId: 'popost-fact-fonts' },
  ]
}

function outputRows(render: PopostRender, facts: Facts): FactRow[] {
  return [
    {
      label: '成片摘要',
      value: render.outputSha256
        ? `${shortDigest(render.outputSha256, 20)} · ${formatBytes(render.outputBytes)}`
        : '未产出',
      testId: 'popost-fact-sha',
      ...(render.outputSha256 ? { title: render.outputSha256 } : {}),
    },
    {
      label: '输出媒体',
      value:
        facts.audioCodec !== '—'
          ? `${facts.outputFileName} · ${facts.movieFrames} 帧 / ${facts.movieDuration}s · ${facts.audioCodec}`
          : `${facts.outputFileName} · ${formatBytes(facts.outputBytes)}`,
      testId: 'popost-fact-media',
    },
    {
      label: '沙箱版本',
      value: `${facts.versions.sandbox} · chromium ${shortDigest(facts.versions.chromium, 30)} · node ${facts.versions.node}`,
      testId: 'popost-fact-versions',
    },
    {
      label: '许可声明',
      value: `${facts.internalUseOnly ? '仅单组织内部验证' : '可用于对外多租户'} · ${facts.licenseNotice}`,
      testId: 'popost-fact-license',
    },
  ]
}

function FactGrid({ render }: { render: PopostRender }) {
  const facts = manifestFacts(render.manifest)
  const rows = [...formatRows(render, facts), ...outputRows(render, facts)]
  return (
    <dl className={styles.factGrid}>
      {rows.map((row) => (
        <div key={row.label} className={styles.factRow}>
          <dt>{row.label}</dt>
          <dd data-testid={row.testId} {...(row.title ? { title: row.title } : {})}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function FailedManifest({ render }: { render: PopostRender }) {
  return (
    <section
      className={styles.panel}
      data-testid="popost-manifest-panel"
      data-render-id={render.renderId}
      data-kind={render.kind}
      data-engine={render.engine}
      data-frames="0"
      data-duration="0"
      data-output-sha=""
    >
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>导出清单与核验事实</p>
          <h2>
            渲染清单 · {renderKindLabel(render.kind)} · {renderStatusLabel(render.status)}
          </h2>
          <p className={styles.small}>
            记录 {render.renderId}（v{render.version} / 第 {render.attempt} 次尝试）· 快照{' '}
            {shortDigest(render.snapshotDigest, 16)}
          </p>
        </div>
        <span className={styles.badgeDanger}>{renderStatusLabel(render.status)}</span>
      </div>
      <p className={styles.errorLine} data-testid="popost-manifest-failure">
        {render.errorCode ?? 'POPOST_RENDER_FAILED'}：{render.errorMessage ?? '渲染失败，未产出成片'}
      </p>
      <p className={styles.small}>未产出成片与场景清单，不提供下载授权；请修正后保存新版本重新渲染。</p>
    </section>
  )
}

export function ManifestPanel({ render }: { render: PopostRender | null }) {
  if (render === null) {
    return (
      <section className={styles.panel} data-testid="popost-manifest-panel" data-empty="true">
        <div className={styles.panelHead}>
          <div>
            <p className={styles.eyebrow}>导出清单与核验事实</p>
            <h2>渲染清单</h2>
            <p className={styles.small}>选择渲染记录后查看解包核对所需的镜头、时长、字体、音轨与摘要。</p>
          </div>
        </div>
        <p className={styles.empty}>还没有渲染记录。生成预览或整片渲染后在这里核对清单。</p>
      </section>
    )
  }
  const facts = manifestFacts(render.manifest)
  if (render.status === 'failed' && facts.scenes.length === 0) {
    return <FailedManifest render={render} />
  }
  return (
    <section
      className={styles.panel}
      data-testid="popost-manifest-panel"
      data-render-id={render.renderId}
      data-kind={render.kind}
      data-engine={render.engine}
      data-frames={facts.frames}
      data-duration={facts.durationSeconds}
      data-output-sha={(render.outputSha256 ?? '').slice(0, 16)}
    >
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>导出清单与核验事实</p>
          <h2>
            渲染清单 · {renderKindLabel(render.kind)} · {renderStatusLabel(render.status)}
          </h2>
          <p className={styles.small}>
            记录 {render.renderId}（v{render.version} / 第 {render.attempt} 次尝试）· 快照{' '}
            {shortDigest(render.snapshotDigest, 16)}
          </p>
        </div>
        <span className={render.status === 'succeeded' ? styles.badge : styles.badgeDanger}>
          {renderStatusLabel(render.status)}
        </span>
      </div>
      <FactGrid render={render} />
      <SceneList render={render} />
    </section>
  )
}
