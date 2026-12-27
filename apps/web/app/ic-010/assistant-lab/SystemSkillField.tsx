import { useEffect, useState } from 'react'
import { fetchSkillOptions } from '../../../lib/model-settings-client.ts'
import styles from './AssistantLab.module.css'

export function SystemSkillField(props: {
  workspaceId: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const [options, setOptions] = useState<Awaited<ReturnType<typeof fetchSkillOptions>>>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    void fetchSkillOptions(props.workspaceId)
      .then((items) => {
        if (live) setOptions(items)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [props.workspaceId])
  if (failed) return <p className={styles.muted}>系统技能加载失败，刷新后重试。</p>
  if (!options.length) return null
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        本轮系统技能
        <select
          className={styles.select}
          value={props.value}
          disabled={props.disabled}
          onChange={(event) => props.onChange(event.target.value)}
        >
          <option value="">不使用</option>
          {options.map((item) => (
            <option key={item.selection} value={item.selection}>
              {item.id}
            </option>
          ))}
        </select>
      </label>
      <span className={styles.muted}>仅本轮只读，模型可读取所选技能的附件。回复仅当次显示。</span>
    </div>
  )
}
