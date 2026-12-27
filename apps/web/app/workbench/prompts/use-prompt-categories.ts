'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  createPromptCategory,
  listPromptCategories,
  updatePromptCategory,
  type PromptCategoryView,
} from '../../../lib/prompt-library-client.ts'
import { promptErrorMessage, type PromptNoticeHandler } from './prompt-panel-utils.ts'

export function usePromptCategories(workspaceId: string, notify: PromptNoticeHandler) {
  const [categories, setCategories] = useState<PromptCategoryView[]>([])
  const [busy, setBusy] = useState(false)
  const reload = useCallback(async () => {
    try {
      setCategories(await listPromptCategories(workspaceId))
    } catch (error) {
      notify('error', promptErrorMessage(error, '读取提示词分类失败'))
    }
  }, [workspaceId, notify])
  useEffect(() => {
    void reload()
  }, [reload])
  async function create(
    code: string,
    name: string,
    system: boolean,
  ): Promise<PromptCategoryView | undefined> {
    setBusy(true)
    try {
      const created = await createPromptCategory(workspaceId, {
        code,
        name,
        ...(system ? { sourceKind: 'system' } : {}),
      })
      notify('ok', `已创建分类：${created.name}`)
      await reload()
      return created
    } catch (error) {
      notify('error', promptErrorMessage(error, '创建提示词分类失败'))
      return undefined
    } finally {
      setBusy(false)
    }
  }
  async function toggle(category: PromptCategoryView): Promise<void> {
    setBusy(true)
    try {
      const updated = await updatePromptCategory(workspaceId, category.code, {
        expectedVersion: category.version,
        enabled: !category.enabled,
      })
      notify('ok', updated.enabled ? `已启用分类：${updated.name}` : `已停用分类：${updated.name}`)
      await reload()
    } catch (error) {
      notify('error', promptErrorMessage(error, '更新提示词分类失败'))
    } finally {
      setBusy(false)
    }
  }
  return { categories, busy, reload, create, toggle }
}
