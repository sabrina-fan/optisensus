import { useEffect, useState } from 'react'
import {
  fetchIcSystemPrompts,
  saveIcSystemPrompts,
  type IcSystemPrompts,
} from '../../../../lib/model-settings-client.ts'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage } from './model-settings-ui.ts'
import { useMountedRef, useSingleFlight } from './use-model-request.ts'

const fields = [
  ['image', '图像'],
  ['video', '视频'],
  ['text', '文本与问答'],
  ['workflow', '工作流运行'],
  ['workflowAgent', '工作流助手'],
] as const

function useIcSystemPrompts(base: string) {
  const [draft, setDraft] = useState<IcSystemPrompts>()
  const [savedSkills, setSavedSkills] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const mounted = useMountedRef()
  const { run, locked } = useSingleFlight(setSaving)

  useEffect(() => {
    let active = true
    fetchIcSystemPrompts(base, true)
      .then((value) => {
        if (active) {
          setDraft(value)
          setSavedSkills(value.systemSkills)
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
    return () => {
      active = false
    }
  }, [base])

  function save() {
    if (!draft || locked.current) return
    void run(async () => {
      setError(undefined)
      setSaved(false)
      try {
        const { systemSkills, ...prompts } = draft
        const changed = systemSkills !== savedSkills
        const result = await saveIcSystemPrompts(base, changed ? draft : prompts)
        if (!mounted.current) return
        const nextSkills = changed ? result.systemSkills : savedSkills
        setDraft({ ...result, ...(nextSkills && { systemSkills: nextSkills }) })
        setSavedSkills(nextSkills)
        setSaved(true)
      } catch (cause) {
        if (mounted.current) setError(errorMessage(cause))
      }
    })
  }

  function change(key: keyof IcSystemPrompts, value: string) {
    if (draft) setDraft({ ...draft, [key]: value })
    setSaved(false)
  }

  return { draft, error, saving, saved, save, change }
}

function SystemSkillEditor({ state }: { state: ReturnType<typeof useIcSystemPrompts> }) {
  const { draft, change, saving, save, saved } = state
  if (!draft) return null
  return (
    <>
      <details>
        <summary>系统技能与附件</summary>
        <p className={styles.hint}>
          填写 JSON 数组，留空清除。每项包含 id（小写字母开头）、enabled（true 或
          false）、instruction（正文）和 files（附件数组）。附件包含 path 和 content，仅支持正文中点名的 .md
          或 .txt 文件名，内容直接填纯文本。请勿填写私人资料。
        </p>
        <label className={styles.field}>
          系统技能配置
          <textarea
            className={styles.textarea}
            rows={9}
            spellCheck={false}
            value={draft.systemSkills ?? ''}
            readOnly={saving}
            onChange={(event) => change('systemSkills', event.target.value)}
          />
        </label>
      </details>
      <div className={styles.actions}>
        <button className={styles.primaryButton} type="button" disabled={saving} onClick={save}>
          {saving ? '保存中…' : '保存系统提示词'}
        </button>
        {saved ? (
          <span className={styles.okBadge} role="status">
            系统提示词已保存
          </span>
        ) : null}
      </div>
    </>
  )
}

export function IcSystemPromptsPanel({ base, canManage }: { base: string; canManage: boolean }) {
  const state = useIcSystemPrompts(base)
  const { draft, error, saving, change } = state
  return (
    <section className={styles.section} aria-label="无限画布系统提示词">
      <div className={styles.sectionHead}>
        <h3>无限画布系统提示词</h3>
        <span className={styles.badge}>{canManage ? '工作空间设置' : '只读'}</span>
      </div>
      <p className={styles.hint}>本空间成员可查看；留空使用默认设置，工作流助手保留内置指令。</p>
      {error ? (
        <p className={styles.noticeError} role="alert">
          {error}
        </p>
      ) : null}
      {!draft && !error ? <p className={styles.hint}>正在读取系统提示词…</p> : null}
      {draft ? (
        <div className={`${styles.grid} ${styles.promptGrid}`}>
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
      {canManage ? <SystemSkillEditor state={state} /> : null}
    </section>
  )
}
