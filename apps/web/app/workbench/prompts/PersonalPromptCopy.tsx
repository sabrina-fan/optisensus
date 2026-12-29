'use client'

import { useRef, useState } from 'react'
import { createPersonalText } from '../../../lib/personal-assets-client.ts'
import { personalAssetsBasePath } from '../../../lib/personal-assets-model.ts'
import type { PromptEntryView, PromptCategoryView } from '../../../lib/prompt-library-client.ts'
import styles from './PromptPanel.module.css'

type CopyProps = { workspaceId: string; entry: PromptEntryView; category: PromptCategoryView }

export function PersonalPromptCopy({ workspaceId, entry, category }: CopyProps) {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function copy() {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    const tags = entry.tags.filter((tag) => tag.length <= 40).slice(0, 20)
    const label = category.name.length <= 60 ? category.name : null
    const input = {
      title: entry.title,
      content: entry.promptText,
      tags,
      category: label,
      source: 'prompt-library',
      metadata: {
        promptId: entry.id,
        promptVersion: entry.version,
        categoryCode: entry.categoryCode,
        categoryName: category.name,
        sourceKind: category.sourceKind,
        tags: entry.tags,
      },
    }
    const result = await createPersonalText(personalAssetsBasePath(workspaceId), input)
    setBusy(result.ok)
    locked.current = result.ok
    const note = tags.length !== entry.tags.length || !label ? '超限标签或分类保留在来源信息中。' : ''
    setMessage(result.ok ? '已加入我的素材 · 独立副本' + note : result.message)
  }
  return (
    <>
      {!(busy && message) && (
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => void copy()}>
          {busy && !message ? '正在保存…' : '加入我的素材'}
        </button>
      )}
      {message && <span role="status">{message}</span>}
    </>
  )
}
