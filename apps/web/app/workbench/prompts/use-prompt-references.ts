'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  createPromptReference,
  listPromptReferences,
  readPromptReference,
  type PromptReferenceView,
} from '../../../lib/prompt-library-client.ts'
import { promptErrorMessage, type PromptNoticeHandler } from './prompt-panel-utils.ts'

export function usePromptReferences(workspaceId: string, notify: PromptNoticeHandler) {
  const [references, setReferences] = useState<PromptReferenceView[]>([])
  const [readback, setReadback] = useState<PromptReferenceView | undefined>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setReferences(await listPromptReferences(workspaceId))
    } catch (error) {
      notify('error', promptErrorMessage(error, '读取生成引用快照失败'))
    } finally {
      setLoading(false)
    }
  }, [workspaceId, notify])
  useEffect(() => {
    void reload()
  }, [reload])
  async function create(
    promptId: string,
    parameters: Record<string, unknown>,
  ): Promise<PromptReferenceView | undefined> {
    setBusy(true)
    try {
      const created = await createPromptReference(workspaceId, promptId, parameters)
      setReadback(created)
      notify('ok', `已保存生成快照：${created.id}`)
      await reload()
      return created
    } catch (error) {
      notify('error', promptErrorMessage(error, '保存生成引用快照失败'))
      return undefined
    } finally {
      setBusy(false)
    }
  }
  async function read(referenceId: string): Promise<void> {
    setBusy(true)
    try {
      const reference = await readPromptReference(workspaceId, referenceId)
      setReadback(reference)
      notify('ok', `已读回生成快照：${reference.id}`)
    } catch (error) {
      notify('error', promptErrorMessage(error, '读回生成引用快照失败'))
    } finally {
      setBusy(false)
    }
  }
  return { references, readback, loading, busy, reload, create, read }
}
