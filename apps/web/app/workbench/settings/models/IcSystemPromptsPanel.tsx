import { useEffect, useState } from 'react'
import {
  fetchIcSystemPrompts,
  saveIcSystemPrompts,
  type IcSystemPrompts,
} from '../../../../lib/model-settings-client.ts'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage } from './model-settings-ui.ts'

const fields = [
  ['image', '图像'],
  ['video', '视频'],
  ['text', '文本与问答'],
  ['workflow', '工作流运行'],
  ['workflowAgent', '工作流助手'],
] as const

function useIcSystemPrompts(base: string) {
  const [draft, setDraft] = useState<IcSystemPrompts>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let active = true
    fetchIcSystemPrompts(base)
      .then((value) => {
        if (active) setDraft(value)
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
    return () => {
      active = false
    }
  }, [base])

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    setError(undefined)
    setSaved(false)
    try {
      setDraft(await saveIcSystemPrompts(base, draft))
      setSaved(true)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  function change(key: keyof IcSystemPrompts, value: string) {
    if (draft) setDraft({ ...draft, [key]: value })
    setSaved(false)
  }

  return { draft, error, saving, saved, save, change }
}

export function IcSystemPromptsPanel({ base, canManage }: { base: string; canManage: boolean }) {
  const { draft, error, saving, saved, save, change } = useIcSystemPrompts(base)
  return (
    <section className={styles.section} aria-label="无限画布系统提示词">
      <div className={styles.sectionHead}>
        <h3>无限画布系统提示词</h3>
        <span className={styles.badge}>{canManage ? '工作空间设置' : '只读'}</span>
      </div>
      <p className={styles.hint}>本工作空间的成员可查看。留空使用默认设置，工作流助手保留内置指令。</p>
      {error ? (
        <p className={styles.noticeError} role="alert">
          {error}
        </p>
      ) : null}
      {!draft && !error ? <p className={styles.hint}>正在读取系统提示词…</p> : null}
      {draft ? (
        <div className={styles.grid}>
          {fields.map(([key, label]) => (
            <label className={styles.field} key={key}>
              {label}
              <textarea
                className={styles.textarea}
                value={draft[key]}
                placeholder="使用默认设置"
                readOnly={!canManage || saving}
                onChange={(event) => change(key, event.target.value)}
              />
            </label>
          ))}
        </div>
      ) : null}
      {canManage && draft ? (
        <div className={styles.actions}>
          <button
            className={styles.primaryButton}
            type="button"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? '保存中…' : '保存系统提示词'}
          </button>
          {saved ? (
            <span className={styles.okBadge} role="status">
              系统提示词已保存
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
