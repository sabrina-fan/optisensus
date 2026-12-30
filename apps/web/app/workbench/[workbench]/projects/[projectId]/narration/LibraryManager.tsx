'use client'
import { useEffect, useRef, useState } from 'react'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmLibraries, JmLibrary, JmRole } from '../../../../../../lib/narration-types.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import { libraryApi } from '../../../../../../lib/jm-library-client.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import { useLatestRequest } from './use-latest-request.ts'
import styles from './narration.module.css'
import css from './library.module.css'

type Props = JmLibraries & {
  workspaceId: string
  projectId: string
  purpose: string
  disabled: boolean
  reload: () => Promise<void>
}
type LibraryAction = () => Promise<unknown>
type Tools = {
  api: ReturnType<typeof libraryApi>
  run: (action: LibraryAction) => void
  save: (action: LibraryAction) => void
}

export function LibraryManager(props: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={styles.ghostButton}
        ref={trigger}
        aria-label="管理人物与音色"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        人物与音色
      </button>
      {open && !props.disabled ? (
        <LibraryDialog
          {...props}
          close={() => {
            setOpen(false)
            trigger.current?.focus()
          }}
        />
      ) : null}
    </>
  )
}

function useManager(props: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, select] = useState('')
  const [trash, setTrash] = useState<{ id: string; name: string }[]>([])
  const api = libraryApi(props.workspaceId)
  const authoring = useAuthoringScope({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
  })
  function run(action: LibraryAction) {
    void runAuthoringTask({
      scope: authoring,
      key: 'library-manager',
      exclusive: true,
      start: () => {
        setBusy(true)
        setError('')
      },
      work: action,
      failure: (caught) => setError(errorMessageOf(caught)),
      finish: () => setBusy(false),
    })
  }
  function save(action: LibraryAction) {
    void runAuthoringTask({
      scope: authoring,
      key: 'library-manager',
      exclusive: true,
      start: () => {
        setBusy(true)
        setError('')
      },
      work: async () => {
        const result = await action()
        const [items] = await Promise.all([api.trash(), props.reload()])
        return { items, result }
      },
      success: ({ items, result }) => {
        setTrash(items)
        if (typeof result === 'string') select(result)
      },
      failure: (caught) => setError(errorMessageOf(caught)),
      finish: () => setBusy(false),
    })
  }
  return { api, busy, error, id, select, trash, run, save, setTrash, setError }
}

function LibraryDialog(props: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const manager = useManager(props)
  const { busy, error, setTrash, setError } = manager
  const requests = useLatestRequest()

  useEffect(() => {
    dialog.current?.showModal()
    const ticket = requests.begin()
    void libraryApi(props.workspaceId)
      .trash()
      .then((items) => {
        if (requests.isCurrent(ticket)) setTrash(items)
      })
      .catch((reason: unknown) => {
        if (requests.isCurrent(ticket)) setError(errorMessageOf(reason))
      })
    return () => {
      requests.invalidate()
    }
  }, [props.workspaceId, requests, setTrash, setError])
  return (
    <dialog
      className={css.dialog}
      ref={dialog}
      aria-label="人物与音色素材库"
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onClose={props.close}
      onCancel={(event) => {
        if (busy) event.preventDefault()
      }}
    >
      <header>
        <strong>人物与音色素材库</strong>
        <button
          type="button"
          className={styles.ghostButton}
          disabled={busy}
          onClick={() => dialog.current?.close()}
        >
          关闭
        </button>
      </header>
      {busy ? <p role="status">正在核对素材…</p> : null}
      {error ? (
        <p role="alert" className={styles.noticeError}>
          {error}
        </p>
      ) : null}
      <LibraryFields {...props} manager={manager} />
    </dialog>
  )
}

function CreateLibrary({ api, save, projectId, purpose }: Tools & Pick<Props, 'projectId' | 'purpose'>) {
  const [name, setName] = useState('')
  const [allow, setAllow] = useState(false)
  function create() {
    save(async () => {
      const id = await api.create(name.trim(), purpose, projectId, allow)
      setName('')
      setAllow(false)
      return id
    })
  }
  return (
    <section>
      <label className={styles.field}>
        新素材名称
        <input className={styles.input} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <small>仅限本项目 · {purpose === 'tour' ? '场景带看' : '口播'} · 不设到期日</small>
      <div>
        <label>
          <input type="checkbox" checked={allow} onChange={(event) => setAllow(event.target.checked)} />
          允许发送给授权模型
        </label>
        <button type="button" className={styles.primaryButton} disabled={!name.trim()} onClick={create}>
          创建素材
        </button>
      </div>
    </section>
  )
}

function LibraryDetails(props: Tools & { item: JmLibrary; isDefault: boolean }) {
  const { api, save, item, isDefault } = props
  const [confirm, setConfirm] = useState(false)
  const [name, setName] = useState(item.name)
  return (
    <>
      <div>
        <label className={styles.field}>
          修改名称
          <input className={styles.input} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button
          type="button"
          className={styles.ghostButton}
          disabled={!name.trim() || name.trim() === item.name}
          onClick={() => save(() => api.rename(item.id, name.trim()))}
        >
          保存名称
        </button>
        <button
          type="button"
          className={styles.ghostButton}
          disabled={!isDefault && !item.ready}
          onClick={() => save(() => api.setDefault(isDefault ? null : item.id))}
        >
          {isDefault ? '取消默认' : '设为默认'}
        </button>
      </div>
      <small>
        {item.authorization.externalTransmission ? '允许发送给授权模型' : '未授权外传'} ·{' '}
        {item.authorization.validUntil ?? '不设到期日'}
      </small>
      <LibraryMedia {...props} role="person" />
      <LibraryMedia {...props} role="voice" />
      {confirm ? (
        <div>
          已有任务副本会保留。
          <button
            type="button"
            className={styles.dangerButton}
            onClick={() => save(() => api.remove(item.id))}
          >
            确认移入
          </button>
          <button type="button" className={styles.ghostButton} onClick={() => setConfirm(false)}>
            取消
          </button>
        </div>
      ) : (
        <button type="button" className={styles.dangerLink} onClick={() => setConfirm(true)}>
          移入素材回收站
        </button>
      )}
    </>
  )
}

function LibraryMedia({ api, item, role, run, save }: Tools & { item: JmLibrary; role: JmRole }) {
  const label = role === 'person' ? '人物' : '音色'
  const [file, setFile] = useState<File>()
  const [url, setUrl] = useState('')
  const input = useRef<HTMLInputElement>(null)
  function upload() {
    if (!file) return
    save(async () => {
      await api.upload(item.id, role, file)
      setUrl('')
      setFile(undefined)
      if (input.current) input.current.value = ''
    })
  }
  function preview() {
    run(async () => setUrl(await api.preview(item.id, role)))
  }
  return (
    <section>
      <strong>
        {label} · {item.media[role]?.fileName ?? '未上传'}
      </strong>
      <input
        ref={input}
        aria-label={label + '文件'}
        type="file"
        accept={role === 'person' ? 'video/*' : 'audio/*,video/*'}
        onChange={(event) => setFile(event.target.files?.[0])}
      />
      <div>
        <button type="button" className={styles.primaryButton} disabled={!file?.size} onClick={upload}>
          上传{label}
        </button>
        <button type="button" className={styles.ghostButton} disabled={!item.media[role]} onClick={preview}>
          预览{label}
        </button>
      </div>
      {url && role === 'person' ? <video controls src={url} playsInline /> : null}
      {url && role === 'voice' ? <audio controls src={url} /> : null}
    </section>
  )
}

function LibraryFields(props: Props & { manager: ReturnType<typeof useManager> }) {
  const { manager } = props
  const { busy, id, select, trash, api, save } = manager
  const chosen = props.libraries.find((item) => item.id === id)
  return (
    <fieldset disabled={busy}>
      <CreateLibrary {...manager} projectId={props.projectId} purpose={props.purpose} />
      <label className={styles.field}>
        管理素材
        <select
          className={styles.select}
          value={chosen?.id ?? ''}
          onChange={(event) => select(event.target.value)}
        >
          <option value="">选择素材</option>
          {props.libraries.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.purpose === 'tour' ? '带看' : '口播'}
              {item.id === props.defaultLibraryId ? ' · 默认' : ''}
            </option>
          ))}
        </select>
      </label>
      {chosen ? (
        <LibraryDetails
          key={chosen.id}
          {...manager}
          item={chosen}
          isDefault={chosen.id === props.defaultLibraryId}
        />
      ) : null}
      {trash.length ? <strong>素材回收站</strong> : null}
      {trash.map((item) => (
        <button
          type="button"
          className={styles.ghostButton}
          key={item.id}
          onClick={() => save(() => api.restore(item.id))}
        >
          恢复 {item.name}
        </button>
      ))}
    </fieldset>
  )
}
