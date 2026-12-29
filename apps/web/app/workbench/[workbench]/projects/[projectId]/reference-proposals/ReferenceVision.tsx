'use client'

import { useEffect, useState } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import { visionRequest } from '../../../../../../lib/reference-proposal-client.ts'
import { referenceAssetKey, referenceSecondsLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceVideoAsset } from '../../../../../../lib/reference-proposal-types.ts'
import type { VisionState, Session } from './use-reference-vision.ts'
import { ReferenceMonitor } from './ReferenceMonitor.tsx'
import { referenceAssetLabel } from './reference-asset-label.ts'
import styles from './reference.module.css'

function Strip({ base, id }: { base: string; id: string }) {
  const [frames, setFrames] = useState<{ time: string; url: string }[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    visionRequest(base, '/' + encodeURIComponent(id) + '/frames')
      .then((payload) => {
        if (!Array.isArray(payload.frames) || payload.frames.length !== 5) throw new Error()
        const list = payload.frames.map((item: unknown) => {
          const frame = asRecord(item)
          if (typeof frame?.time !== 'string' || typeof frame.url !== 'string') throw new Error()
          return { time: frame.time, url: frame.url }
        })
        if (active) setFrames(list)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [base, id])
  if (failed) return <p className={styles.warning}>参考帧暂时无法预览，请检查素材授权。</p>
  return (
    <div className={styles.visionStrip}>
      {frames.map(({ time, url }, i) => (
        <figure key={i}>
          <img src={url} alt={'参考画面 ' + (i + 1)} onError={() => setFailed(true)} />
          <figcaption>{referenceSecondsLabel(time)}</figcaption>
        </figure>
      ))}
    </div>
  )
}

function Evidence({ base, session }: { base: string; session: Session }) {
  const { analysis, referenceTimes } = session
  return (
    <div className={styles.visionEvidence}>
      <div className={styles.panelHead}>
        <h3>参考片关键帧</h3>
        <span className={styles.badge}>{session.parentId ? '重做结果' : '首轮结果'}</span>
      </div>
      <Strip key={session.id} id={session.id} base={base} />
      <dl className={styles.facts}>
        <div>
          <dt>构图</dt>
          <dd>{analysis.composition}</dd>
        </div>
        <div>
          <dt>字体</dt>
          <dd>{analysis.typography}</dd>
        </div>
        <div>
          <dt>色板</dt>
          <dd>{analysis.palette}</dd>
        </div>
        <div>
          <dt>材质</dt>
          <dd>{analysis.material}</dd>
        </div>
      </dl>
      <h3>运动证据 · {new Set(referenceTimes).size} 个补帧时刻</h3>
      {analysis.motions.map((m, i) => (
        <div className={styles.visionMotion} key={i}>
          <strong>
            {m.from} – {m.to} 秒
          </strong>
          <div>
            {m.path} · {m.easing}
            <p className={styles.note}>
              {m.transition} · {m.adaptation}
            </p>
          </div>
        </div>
      ))}
      <details className={styles.note}>
        <summary>查看取帧时间与模型调用记录</summary>
        {referenceTimes.join(' / ')} 秒<br />
        {session.invocationIds.join(' · ')}
      </details>
    </div>
  )
}

function Inputs({ assets, state }: { assets: ReferenceVideoAsset[]; state: VisionState }) {
  const { draft, update } = state
  return (
    <>
      <div className={styles.visionInputs}>
        {(['video', 'reference'] as const).map((name) => (
          <label key={name} className={styles.field}>
            {name === 'video' ? '原片视频' : '参考视频'}
            <select value={draft[name]} onChange={(e) => update({ [name]: e.target.value })}>
              <option value="">请选择项目素材</option>
              {assets.map((a) => (
                <option key={referenceAssetKey(a)} value={referenceAssetKey(a)}>
                  {referenceAssetLabel(a)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {(['start', 'end'] as const).map((name) => (
          <label key={name} className={styles.field}>
            {name === 'start' ? '分析起点' : '分析终点'}（秒）
            <input
              type="number"
              min="0"
              max="1800"
              step=".001"
              value={draft[name]}
              onChange={(e) => update({ [name]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {draft.end && !state.valid ? (
        <p className={styles.warning}>请在 0 至 1800 秒内选择有效区间，终点须晚于起点。</p>
      ) : null}
      <label className={styles.field}>
        口播文案（选填）
        <textarea
          rows={3}
          placeholder="输入需要匹配参考风格的原片文案"
          value={draft.script}
          onChange={(e) => update({ script: e.target.value })}
        />
      </label>
      <VisionModel state={state} />
      <Consent state={state} />
    </>
  )
}

type VisionProps = {
  base: string
  assetsBase: string
  state: VisionState
  openGallery: () => void
  choice: string
  assets: ReferenceVideoAsset[]
  canWrite: boolean
}

function StudyPreview({ base, assetsBase, state, assets, canWrite }: VisionProps) {
  return (
    <div className={styles.visionEvidence}>
      {!canWrite && !assets.length && !state.selected ? (
        <p className={styles.note}>暂无双片研究记录。</p>
      ) : (
        <ReferenceMonitor
          canWrite={canWrite}
          base={assetsBase}
          assets={assets}
          video={state.draft.video}
          reference={state.draft.reference}
        />
      )}
      {state.selected && <Evidence session={state.selected} base={base} />}
    </div>
  )
}

export function ReferenceVision(props: VisionProps) {
  const { state, openGallery, choice, assets, canWrite } = props
  const toolbar = (
    <>
      <VisionHeader state={state} openGallery={openGallery} canWrite={canWrite} />
      {choice && (
        <p role="status" className={styles.choice}>
          {choice}
        </p>
      )}
      {state.error ? (
        <p role="alert" className={styles.warning}>
          {state.error}
          {state.selected ? '。下方保留上次结果。' : ''}
        </p>
      ) : null}
    </>
  )
  const preview = <StudyPreview {...props} />
  const context = <StudyContext canWrite={canWrite} state={state} assets={assets} />
  return (
    <section className={styles.panel} data-testid="reference-vision">
      <WorkspaceLayout
        variant="editor"
        label={canWrite ? '双片研究设置' : '双片研究记录'}
        toolbar={toolbar}
        player={canWrite && preview}
      >
        {canWrite ? (
          context
        ) : (
          <div className={styles.stack}>
            {preview}
            {context}
          </div>
        )}
      </WorkspaceLayout>
    </section>
  )
}

function VisionModel({ state }: { state: VisionState }) {
  const { draft, update, models, selected, model } = state
  return (
    <>
      <label className={styles.field}>
        图文模型
        <select value={draft.profileKey} onChange={(e) => update({ profileKey: e.target.value })}>
          <option value="">请选择已授权模型</option>
          {models.map((p) => (
            <option key={p.profileKey} value={p.profileKey}>
              {p.displayName} · {p.modelId} · v{p.configVersion}
            </option>
          ))}
        </select>
      </label>
      {!state.busy && !models.length ? (
        <p className={styles.note}>暂无可用图文模型，请先在模型设置中启用图片理解。</p>
      ) : null}
      {selected && selected.configVersion !== model?.configVersion ? (
        <p className={styles.warning}>模型版本已变化，请新建研究。</p>
      ) : null}
    </>
  )
}

function Consent({ state }: { state: VisionState }) {
  const { draft, update, model, selected } = state
  return (
    <>
      <label className={styles.visionAck}>
        <input type="checkbox" checked={draft.ack} onChange={(e) => update({ ack: e.target.checked })} />
        <span>
          同意将本轮文案、原片与参考片的必要画面（含唯一匹配且已授权的样片、成片画面）
          {selected ? '和上轮研究结果' : ''}发送给
          {model ? model.provider + ' / ' + model.modelId : '所选模型'}。不发送完整视频或音轨。
        </span>
      </label>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={!state.ready || (!!selected && selected.configVersion !== model?.configVersion)}
        onClick={() => void state.submit()}
      >
        {state.busy ? '处理中…' : selected ? '重做参考方案' : '开始图文分析'}
      </button>
    </>
  )
}

function VisionHeader({
  state,
  openGallery,
  canWrite,
}: {
  state: VisionState
  openGallery: () => void
  canWrite: boolean
}) {
  return (
    <div className={styles.visionHead}>
      <div>
        <h2>双片对照</h2>
        {canWrite && <p className={styles.note}>原片 3 帧 · 参考片 5 帧，按需补帧。</p>}
      </div>
      <button
        className="os-button"
        type="button"
        onClick={openGallery}
        disabled={state.busy}
        aria-haspopup="dialog"
      >
        {canWrite ? '从图鉴选参考片' : '浏览风格图鉴'}
      </button>
      {(canWrite || state.sessions.length > 0) && (
        <label className={styles.field}>
          研究历史
          <select
            value={state.selected?.id ?? ''}
            disabled={state.busy}
            onChange={(e) => state.select(e.target.value)}
          >
            {canWrite && <option value="">新建研究</option>}
            {state.sessions.map((s, i) => (
              <option key={s.id} value={s.id}>
                {s.parentId ? '重做' : '首轮'} · {new Date(s.createdAt).toLocaleString('zh-CN')} ·{' '}
                {state.sessions.length - i}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}

function StudyContext({
  canWrite,
  state,
  assets,
}: {
  canWrite: boolean
  state: VisionState
  assets: ReferenceVideoAsset[]
}) {
  return canWrite ? (
    <fieldset className={styles.visionForm} disabled={state.busy}>
      <Inputs assets={assets} state={state} />
    </fieldset>
  ) : (
    state.selected && (
      <dl className={styles.facts}>
        <div>
          <dt>参考区间</dt>
          <dd>
            {state.selected.reference.startSeconds}–{state.selected.reference.endSeconds} 秒
          </dd>
        </div>
        {state.selected.script && (
          <div>
            <dt>口播文案</dt>
            <dd>{state.selected.script}</dd>
          </div>
        )}
      </dl>
    )
  )
}
