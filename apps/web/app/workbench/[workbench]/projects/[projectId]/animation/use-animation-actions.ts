'use client'

import { useCallback, useRef } from 'react'
import {
  animationErrorText,
  createAnimationSnapshot,
  fetchAnimationRecipes,
  fetchAnimationSnapshots,
  fetchAnimationTemplates,
  renderAnimationSnapshot,
  verifyAnimationRenderResult,
} from '../../../../../../lib/animation-client.ts'
import {
  renderResultNotice,
  shortDigest,
  verifyResultNotice,
  type CreateSnapshotRequest,
} from '../../../../../../lib/animation-model.ts'
import type { AnimationRenderView } from '../../../../../../lib/animation-types.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { AnimationConsistencyController } from './use-animation-consistency.ts'
import type { AnimationDocumentsController } from './use-animation-store.ts'

export type AnimationMode = 'preview' | 'final'

export function useSnapshotSelection(
  docs: AnimationDocumentsController,
  consistency: AnimationConsistencyController,
) {
  const { selectedId, detail, setSelectedId, setDetail, setError, setNotice, loadDetail } = docs
  const reset = consistency.reset
  return useCallback(
    (snapshotId: string) => {
      if (snapshotId === selectedId && detail) return
      setError(null)
      setNotice(null)
      setSelectedId(snapshotId)
      setDetail(null)
      reset()
      void loadDetail(snapshotId)
    },
    [selectedId, detail, setSelectedId, setDetail, setError, setNotice, loadDetail, reset],
  )
}

export function useSnapshotCreation(
  base: string,
  docs: AnimationDocumentsController,
  consistency: AnimationConsistencyController,
) {
  const inFlight = useRef(false)
  const { setBusy, setError, setNotice, setSnapshots, setSelectedId, setDetail, loadDetail } = docs
  const reset = consistency.reset
  return useCallback(
    async (request: CreateSnapshotRequest): Promise<boolean> => {
      if (inFlight.current) return false
      inFlight.current = true
      setBusy('creating')
      setError(null)
      setNotice(null)
      try {
        const created = await createAnimationSnapshot(base, request)
        setSnapshots(await fetchAnimationSnapshots(base))
        setSelectedId(created.snapshotId)
        setDetail(null)
        reset()
        await loadDetail(created.snapshotId)
        setNotice(
          `已创建参数快照 ${shortDigest(created.snapshotDigest)}，模板版本冻结为 v${created.template.version}。`,
        )
        return true
      } catch (cause) {
        setError(animationErrorText(cause, '动画参数快照创建失败'))
        return false
      } finally {
        inFlight.current = false
        setBusy(null)
      }
    },
    [base, setBusy, setError, setNotice, setSnapshots, setSelectedId, setDetail, loadDetail, reset],
  )
}

export function useAnimationRenderActions(base: string, docs: AnimationDocumentsController) {
  const inFlight = useRef(false)
  const { selectedId, setBusy, setError, setNotice, setDetail, loadDetail } = docs

  const render = useCallback(
    async (mode: AnimationMode) => {
      if (!selectedId || inFlight.current) return
      inFlight.current = true
      setBusy(mode)
      setError(null)
      setNotice(null)
      try {
        const result = await renderAnimationSnapshot(base, selectedId, mode)
        await loadDetail(selectedId)
        setNotice(renderResultNotice(mode, result.verification))
      } catch (cause) {
        setError(animationErrorText(cause, mode === 'preview' ? '动画预览渲染失败' : '动画正式渲染失败'))
      } finally {
        inFlight.current = false
        setBusy(null)
      }
    },
    [base, selectedId, setBusy, setError, setNotice, loadDetail],
  )

  const verify = useCallback(
    async (target: AnimationRenderView) => {
      if (inFlight.current) return
      inFlight.current = true
      setBusy(`verify-${target.mode}`)
      setError(null)
      setNotice(null)
      try {
        const verification = await verifyAnimationRenderResult(base, target.renderId)
        setDetail((current) =>
          current
            ? {
                ...current,
                renders: current.renders.map((entry) =>
                  entry.renderId === target.renderId ? { ...entry, verification } : entry,
                ),
              }
            : current,
        )
        setNotice(verifyResultNotice(target.mode, verification))
      } catch (cause) {
        setError(animationErrorText(cause, '动画渲染结果核对失败'))
      } finally {
        inFlight.current = false
        setBusy(null)
      }
    },
    [base, setBusy, setError, setNotice, setDetail],
  )

  return { render, verify }
}

async function loadWorkspaceData(base: string, templatesBase: string, assetsBase: string) {
  const [recipes, templates, assets, snapshots] = await Promise.all([
    fetchAnimationRecipes(base),
    fetchAnimationTemplates(templatesBase),
    fetchPreviewAssets(assetsBase),
    fetchAnimationSnapshots(base),
  ])
  return { recipes, templates, assets, snapshots }
}

function nextSelectedSnapshotId(
  snapshots: Awaited<ReturnType<typeof fetchAnimationSnapshots>>,
  selectedId: string,
): string {
  const current = snapshots.find((entry) => entry.snapshotId === selectedId) ?? snapshots.at(-1)
  return current?.snapshotId ?? ''
}

type RefreshInput = {
  base: string
  templatesBase: string
  assetsBase: string
  selectedId: string
  docs: AnimationDocumentsController
  reset: () => void
}

async function runRefresh(input: RefreshInput): Promise<void> {
  const { base, templatesBase, assetsBase, selectedId, docs, reset } = input
  docs.setBusy('refreshing')
  docs.setError(null)
  docs.setNotice(null)
  try {
    const { recipes, templates, assets, snapshots } = await loadWorkspaceData(base, templatesBase, assetsBase)
    docs.setRecipes(recipes)
    docs.setTemplates(templates)
    docs.setAssets(assets)
    docs.setSnapshots(snapshots)
    docs.setLoadError(null)
    const nextId = nextSelectedSnapshotId(snapshots, selectedId)
    docs.setSelectedId(nextId)
    reset()
    if (nextId) await docs.loadDetail(nextId)
    else docs.setDetail(null)
    docs.setNotice('已刷新配方、模板、素材与快照。')
  } catch (cause) {
    docs.setError(animationErrorText(cause, '代码动画刷新失败'))
  } finally {
    docs.setBusy(null)
  }
}

export function useAnimationRefresh(
  base: string,
  templatesBase: string,
  assetsBase: string,
  docs: AnimationDocumentsController,
  consistency: AnimationConsistencyController,
) {
  const inFlight = useRef(false)
  const { selectedId } = docs
  const reset = consistency.reset
  return useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      await runRefresh({ base, templatesBase, assetsBase, selectedId, docs, reset })
    } finally {
      inFlight.current = false
    }
  }, [
    base,
    templatesBase,
    assetsBase,
    selectedId,
    docs.setBusy,
    docs.setError,
    docs.setNotice,
    docs.setRecipes,
    docs.setTemplates,
    docs.setAssets,
    docs.setSnapshots,
    docs.setLoadError,
    docs.setSelectedId,
    docs.setDetail,
    docs.loadDetail,
    reset,
  ])
}

export function useConsistencyRunner(
  docs: AnimationDocumentsController,
  consistency: AnimationConsistencyController,
) {
  const inFlight = useRef(false)
  const { selectedId, setBusy, setError } = docs
  const { load } = consistency
  return useCallback(async () => {
    if (!selectedId || inFlight.current) return
    inFlight.current = true
    try {
      setBusy('consistency')
      setError(null)
      await load(selectedId)
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }, [selectedId, setBusy, setError, load])
}
