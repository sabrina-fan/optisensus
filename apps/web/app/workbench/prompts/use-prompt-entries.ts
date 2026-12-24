'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  createPromptEntry,
  deletePromptEntry,
  listPromptEntries,
  updatePromptEntry,
  type PromptEntryInput,
  type PromptEntryUpdateInput,
  type PromptEntryView,
  type PromptListQuery,
  type PromptListResult,
} from '../../../lib/prompt-library-client.ts'
import { promptErrorMessage, type PromptNoticeHandler } from './prompt-panel-utils.ts'

export type PromptFilters = {
  keyword: string
  category: string | undefined
  tags: string[]
}

type EntryActionContext = {
  workspaceId: string
  notify: PromptNoticeHandler
  reload: () => Promise<void>
  setBusy: (busy: boolean) => void
}

const emptyResult: PromptListResult = {
  items: [],
  tags: [],
  categories: [],
  total: 0,
  page: 1,
  pageSize: 20,
}

function queryOf(filters: PromptFilters): PromptListQuery {
  const query: PromptListQuery = { tags: filters.tags, pageSize: 20 }
  const keyword = filters.keyword.trim()
  if (keyword.length > 0) query.keyword = keyword
  if (filters.category !== undefined) query.category = filters.category
  return query
}

async function createEntryAction(
  context: EntryActionContext,
  input: PromptEntryInput,
): Promise<PromptEntryView | undefined> {
  context.setBusy(true)
  try {
    const created = await createPromptEntry(context.workspaceId, input)
    context.notify('ok', `已创建提示词：${created.title}`)
    await context.reload()
    return created
  } catch (error) {
    context.notify('error', promptErrorMessage(error, '创建提示词失败'))
    return undefined
  } finally {
    context.setBusy(false)
  }
}

async function updateEntryAction(
  context: EntryActionContext,
  promptId: string,
  input: PromptEntryUpdateInput,
): Promise<PromptEntryView | undefined> {
  context.setBusy(true)
  try {
    const updated = await updatePromptEntry(context.workspaceId, promptId, input)
    context.notify('ok', `已更新提示词：${updated.title}（版本 ${updated.version}）`)
    await context.reload()
    return updated
  } catch (error) {
    context.notify('error', promptErrorMessage(error, '更新提示词失败'))
    return undefined
  } finally {
    context.setBusy(false)
  }
}

async function removeEntryAction(context: EntryActionContext, prompt: PromptEntryView): Promise<boolean> {
  context.setBusy(true)
  try {
    await deletePromptEntry(context.workspaceId, prompt.id, prompt.version)
    context.notify('ok', `已删除提示词：${prompt.title}，历史生成引用快照保持不变`)
    await context.reload()
    return true
  } catch (error) {
    context.notify('error', promptErrorMessage(error, '删除提示词失败'))
    return false
  } finally {
    context.setBusy(false)
  }
}

export function usePromptEntries(workspaceId: string, filters: PromptFilters, notify: PromptNoticeHandler) {
  const [result, setResult] = useState<PromptListResult>(emptyResult)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setResult(await listPromptEntries(workspaceId, queryOf(filters)))
    } catch (error) {
      notify('error', promptErrorMessage(error, '读取提示词失败'))
    } finally {
      setLoading(false)
    }
  }, [workspaceId, filters, notify])
  useEffect(() => {
    void reload()
  }, [reload])
  const context: EntryActionContext = { workspaceId, notify, reload, setBusy }
  return {
    result,
    loading,
    busy,
    reload,
    create: (input: PromptEntryInput) => createEntryAction(context, input),
    update: (promptId: string, input: PromptEntryUpdateInput) => updateEntryAction(context, promptId, input),
    remove: (prompt: PromptEntryView) => removeEntryAction(context, prompt),
  }
}
