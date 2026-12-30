import { useEffect, useState } from 'react'
import { fetchSkillOptions } from '../../../lib/model-settings-client.ts'
import { createPersonalText, listPersonalAssets } from '../../../lib/personal-assets-client.ts'
import { personalAssetsBasePath, type PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import styles from './SkillPicker.module.css'

type Option = { label: string; selection: string }
type Props = {
  workspaceId: string
  value: string[]
  disabled: boolean
  onChange: (value: string | string[]) => void
}
const category = '创作技能'

function personal(item: PersonalAssetEntryView): Option {
  return { label: '个人 · ' + item.title, selection: item.id + '@' + item.updatedAt }
}

async function loadOptions(workspaceId: string) {
  const [system, library] = await Promise.all([
    fetchSkillOptions(workspaceId),
    listPersonalAssets(personalAssetsBasePath(workspaceId)),
  ])
  if (!library.ok) throw new Error(library.message)
  return [
    ...library.data.entries
      .filter(
        (item) =>
          item.kind === 'text' &&
          item.category === category &&
          item.content?.trim() &&
          item.content.length <= 2000,
      )
      .map(personal),
    ...system.map((item) => ({ label: '公共 · ' + item.id, selection: item.selection })),
  ]
}

function CreateSkill({ workspaceId, created }: { workspaceId: string; created: (option: Option) => void }) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true)
    const result = await createPersonalText(personalAssetsBasePath(workspaceId), {
      title: title.trim(),
      content: content.trim(),
      category,
      tags: [],
    })
    setSaving(false)
    if (!result.ok || !result.data.entry)
      return setError(result.ok ? '未读到新技能，请刷新列表' : result.message)
    setTitle('')
    setContent('')
    setError('')
    created(personal(result.data.entry))
  }
  return (
    <details>
      <summary>新建个人技能</summary>
      <input
        aria-label="技能名称"
        placeholder="技能名称"
        maxLength={200}
        disabled={saving}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <textarea
        aria-label="技能指令"
        placeholder="写下本轮创作要遵循的方法"
        maxLength={2000}
        rows={3}
        disabled={saving}
        value={content}
        onChange={(event) => setContent(event.target.value)}
      />
      <button type="button" disabled={saving || !title.trim() || !content.trim()} onClick={() => void save()}>
        {saving ? '保存中…' : '保存个人技能'}
      </button>
      {error && <span role="alert">{error}</span>}
    </details>
  )
}

function useSkills(workspaceId: string) {
  const [options, setOptions] = useState<Option[]>([])
  const [notice, setNotice] = useState('')
  const [revision, reload] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    void loadOptions(workspaceId)
      .then((items) => {
        if (active) setOptions(items)
      })
      .catch(() => {
        if (active) setNotice('技能加载失败，请刷新列表')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [workspaceId, revision])
  return { options, setOptions, notice, setNotice, loading, reload }
}
export function SkillPicker({ workspaceId, value, disabled, onChange }: Props) {
  const { options, setOptions, notice, setNotice, loading, reload } = useSkills(workspaceId)
  function toggle(selection: string, checked: boolean) {
    if (checked && value.length >= 5) return setNotice('最多选择 5 项技能')
    setNotice('')
    const next = checked ? [...new Set([...value, selection])] : value.filter((id) => id !== selection)
    onChange(next.length ? next : '')
  }
  return (
    <fieldset className={styles.picker} disabled={disabled || loading}>
      <legend>本轮技能 · {value.length}/5</legend>
      <div className={styles.list}>
        {options.map(({ selection, label }) => (
          <label key={selection}>
            <input
              type="checkbox"
              checked={value.includes(selection)}
              onChange={(e) => toggle(selection, e.target.checked)}
            />
            {label}
          </label>
        ))}
      </div>
      <div className={styles.line}>
        <span role="status">{loading ? '正在加载…' : notice || '只读参考，回复仅本轮显示'}</span>
        <button
          type="button"
          onClick={() => {
            onChange('')
            setNotice('')
            reload((n) => n + 1)
          }}
        >
          {value.length ? '清空并刷新' : '刷新列表'}
        </button>
      </div>
      <CreateSkill
        workspaceId={workspaceId}
        created={(item) => {
          setOptions((items) => [item, ...items])
          setNotice('已保存，请勾选使用')
        }}
      />
    </fieldset>
  )
}
