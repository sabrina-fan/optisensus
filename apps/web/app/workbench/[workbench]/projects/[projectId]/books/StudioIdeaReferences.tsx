'use client'

import { useEffect, useState } from 'react'
import {
  registerStudioReference,
  STUDIO_CATEGORIES,
  type StudioBookDetail,
} from '../../../../../../lib/book-studio-client.ts'
import {
  blankReference,
  extraFields,
  importReference,
  referenceBody,
  referenceIssue,
  type ReferenceFields,
} from '../../../../../../lib/book-studio-manual-reference.ts'
import type { StudioReference } from '../../../../../../lib/book-studio-reference-types.ts'
import { frameJobsBasePath } from '../../../../../../lib/frame-jobs-model.ts'
import { listStudioAssets } from '../../../../../../lib/frame-studio-api.ts'
import { videoAssetOptions } from '../../../../../../lib/reference-proposal-model.ts'
import { categoryLabel, errorText } from './book-studio-format.ts'
import type { ReferenceScope } from './StudioReferences.tsx'
import type { StudioRun } from './useBookStudio.ts'
import styles from './book-studio.module.css'
import copyStyles from './manuscript.module.css'
import statusStyles from './status.module.css'

type Props = {
  base: string
  scope: ReferenceScope
  book: StudioBookDetail
  busy: string | null
  canWrite: boolean
  run: StudioRun
}

function ReferenceRecord({ entry }: { entry: StudioReference }) {
  return (
    <article className={copyStyles.ideaCard}>
      <div className={styles.cardHead}>
        <strong>{entry.account}</strong>
        <span className={copyStyles.badge}>{entry.source}</span>
      </div>
      <p className={copyStyles.scriptPreview}>{entry.caption}</p>
      <p className={styles.hint}>
        {categoryLabel(entry.category)} · {entry.created}{' '}
        {entry.researchRun && '· 调研轮次 ' + entry.researchRun} {entry.video ? '· 已关联视频' : ''}
      </p>
      {extraFields.map(([key, label]) =>
        entry[key] && !(key === 'observedAt' && entry.created === entry.observedAt) ? (
          <p className={styles.hint} key={key}>
            {label} · {entry[key]}
          </p>
        ) : null,
      )}
    </article>
  )
}

function useProjectVideos({ workspaceId, projectId }: ReferenceScope) {
  const [videos, setVideos] = useState<ReturnType<typeof videoAssetOptions>>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void listStudioAssets(frameJobsBasePath(workspaceId, projectId)).then((result) => {
      if (!active) return
      if (result.ok) setVideos(videoAssetOptions(result.data.filter((asset) => asset.status === 'active')))
      else setFailed(true)
    })
    return () => {
      active = false
    }
  }, [workspaceId, projectId])
  return { videos, failed }
}

function useReferenceFields() {
  const [version, setVersion] = useState('')
  const [fields, setFields] = useState(blankReference)
  const [legacy, setLegacy] = useState(false)
  const [reading, setReading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  function change(key: keyof ReferenceFields, value: string) {
    setError('')
    setFields((current) => ({ ...current, [key]: value }))
  }
  async function load(file: File) {
    setReading(true)
    setError('')
    setMessage('')
    try {
      const imported = await importReference(file)
      setVersion('')
      setFields(imported.fields)
      setLegacy(imported.legacyVideo)
      setMessage('已载入，请复核后确认登记。')
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setReading(false)
    }
  }
  function reset() {
    setVersion('')
    setLegacy(false)
    setFields(blankReference)
    setMessage('')
    setError('')
  }
  return {
    fields,
    change,
    load,
    reading,
    version,
    setVersion,
    message,
    error,
    legacy,
    skipVideo: () => setLegacy(false),
    reset,
  }
}

function useRegistration({ base, book, busy, run, scope }: Props) {
  const { videos, failed } = useProjectVideos(scope)
  const form = useReferenceFields()
  const selected = videos.find((v) => v.versionId === form.version)
  const body = referenceBody(form.fields)
  const disabled = busy !== null || form.reading
  const needsVideo = form.legacy && !selected
  const duplicate = book.references?.some(
    (entry) => entry.account === body.account && entry.caption === body.caption,
  )
  const issue = form.error || referenceIssue(body)
  const ready = !issue && !disabled && body.account && body.caption && !needsVideo
  function save() {
    if (!ready) return
    void run(
      'register',
      async () => {
        const input = selected
          ? {
              ...body,
              referenceVideo: {
                projectId: scope.projectId,
                assetId: selected.assetId,
                versionId: selected.versionId,
              },
            }
          : body
        const detail = await registerStudioReference(base, book.id, input)
        form.reset()
        return detail
      },
      '选题参考已登记，待核实。',
    )
  }
  return { ...form, save, disabled, ready, videos, failed, needsVideo, duplicate, issue }
}

type RegistrationState = ReturnType<typeof useRegistration>

function MainFields({ fields, change, version, setVersion, videos, failed }: RegistrationState) {
  return (
    <>
      <div className={copyStyles.referenceGrid}>
        <label className={styles.field}>
          参考账号
          <input required value={fields.account} onChange={(e) => change('account', e.target.value)} />
        </label>
        <label className={styles.field}>
          参考分类
          <select value={fields.category ?? ''} onChange={(e) => change('category', e.target.value)}>
            <option value="">默认分类</option>
            {STUDIO_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          选题参考视频（选填）
          <select disabled={failed} value={version} onChange={(e) => setVersion(e.target.value)}>
            <option value="">{failed ? '素材加载失败，请收起后重开' : '不使用参考视频'}</option>
            {videos.map((v) => (
              <option key={v.versionId} value={v.versionId}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={styles.field}>
        参考文案
        <textarea
          rows={3}
          required
          value={fields.caption}
          onChange={(e) => change('caption', e.target.value)}
        />
      </label>
    </>
  )
}

function ExtraFields({ fields, change, message }: RegistrationState) {
  return (
    <details open={Boolean(message)} className={copyStyles.referenceExtra}>
      <summary>补充信息（选填）</summary>
      <div className={copyStyles.referenceGrid}>
        {extraFields.map(([key, label]) => (
          <label key={key} className={styles.field}>
            {label}
            {key === 'note' ? (
              <textarea rows={2} value={fields[key] ?? ''} onChange={(e) => change(key, e.target.value)} />
            ) : (
              <input value={fields[key] ?? ''} onChange={(e) => change(key, e.target.value)} />
            )}
          </label>
        ))}
      </div>
    </details>
  )
}

function Registration(props: Props) {
  const state = useRegistration(props)
  const { disabled, load, message, error, needsVideo, skipVideo, ready, save } = state
  return (
    <fieldset disabled={disabled} className={styles.subPanel}>
      <div className={styles.toolbar}>
        <label className={styles.fileField}>
          导入 JSON（UTF-8，单条，最多 100000 字节）
          <input
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void load(file)
            }}
          />
        </label>
        {message ? (
          <span role="status" className={styles.note}>
            {message}
          </span>
        ) : null}
        {error ? (
          <span className={statusStyles.warning} role="alert">
            {error} 本次未导入，请修改原表单或重新导入。
          </span>
        ) : null}
      </div>
      <MainFields {...state} />
      <ExtraFields {...state} />
      {state.issue && !error ? (
        <p role="alert" className={statusStyles.warning}>
          {state.issue}
        </p>
      ) : null}
      {state.duplicate ? (
        <p className={statusStyles.warning}>账号和文案已登记。确认后将替换原记录，包括补充信息和视频关联。</p>
      ) : null}
      {needsVideo ? (
        <div className={styles.actions}>
          旧视频需要重新选择。
          <button type="button" className="os-button" onClick={skipVideo}>
            不关联旧视频
          </button>
        </div>
      ) : null}
      <div className={styles.actions}>
        <button className="os-button os-button--primary" type="button" disabled={!ready} onClick={save}>
          确认登记
        </button>
      </div>
    </fieldset>
  )
}
export function StudioIdeaReferences(props: Props) {
  const [open, setOpen] = useState(false)
  const entries = props.book.references ?? []
  return (
    <div className={styles.subPanel} data-testid="book-idea-references">
      <div className={styles.cardHead}>
        <button className="os-button" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          选题参考 · {entries.length} 条
        </button>
        <span className={styles.note}>
          {props.canWrite ? '手动登记 · 待核实' : '只读'} · AI 选稿默认参考最近 10 条
        </span>
      </div>
      {open ? (
        <>
          <p className={styles.note}>
            同书相同账号和文案会更新手动记录，已保存的调研记录不能覆盖。登记不会生成稿件或访问链接。
          </p>
          {props.canWrite ? <Registration {...props} /> : null}
          {entries
            .slice()
            .reverse()
            .map((entry) => (
              <ReferenceRecord entry={entry} key={entry.id} />
            ))}
        </>
      ) : null}
    </div>
  )
}
