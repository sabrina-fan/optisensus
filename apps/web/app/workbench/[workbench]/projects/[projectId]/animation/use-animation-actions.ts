'use client'

import { useCallback, useRef, type MutableRefObject } from 'react'
import {
  animationErrorText,
  createAnimationSnapshot,
  fetchAnimationSnapshots,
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
import type { AnimationConsistencyController } from './use-animation-consistency.ts'
import { loadAnimationWorkspaceData, type AnimationDocumentsController } from './use-animation-store.ts'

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

function useAnimationRenderAction(
  base: string,
  docs: AnimationDocumentsController,
  inFlight: MutableRefObject<boolean>,
  selectedIdRef: MutableRefObject<string>,
) {
  const { selectedId, setBusy, setError, setNotice, loadDetail } = docs
  return useCallback(
    async (mode: AnimationMode) => {
      if (!selectedId || inFlight.current) return
      const targetId = selectedId
      inFlight.current = true
      setBusy(mode)
      setError(null)
      setNotice(null)
      try {
        const result = await renderAnimationSnapshot(base, targetId, mode)
        if (selectedIdRef.current !== targetId) return
        await loadDetail(targetId)
        if (selectedIdRef.current !== targetId) return
        setNotice(renderResultNotice(mode, result.verification))
      } catch (cause) {
        if (selectedIdRef.current === targetId) {
          setError(animationErrorText(cause, mode === 'preview' ? '动画预览渲染失败' : '动画正式渲染失败'))
        }
      } finally {
        inFlight.current = false
        setBusy(null)
      }
    },
    [base, selectedId, setBusy, setError, setNotice, loadDetail, inFlight, selectedIdRef],
  )
}

function useAnimationVerifyAction(
  base: string,
  docs: AnimationDocumentsController,
  inFlight: MutableRefObject<boolean>,
  selectedIdRef: MutableRefObject<string>,
) {
  const { setBusy, setError, setNotice, setDetail } = docs
  return useCallback(
    async (target: AnimationRenderView) => {
      if (inFlight.current) return
      const targetSnapshotId = target.snapshotId
      inFlight.current = true
      setBusy(`verify-${target.mode}`)
      setError(null)
      setNotice(null)
      try {
        const verification = await verifyAnimationRenderResult(base, target.renderId)
        if (selectedIdRef.current !== targetSnapshotId) return
        setDetail((current) =>
          current?.snapshot.snapshotId === targetSnapshotId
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
        if (selectedIdRef.current === targetSnapshotId) {
          setError(animationErrorText(cause, '动画渲染结果核对失败'))
        }
      } finally {
        inFlight.current = false
        setBusy(null)
      }
    },
    [base, setBusy, setError, setNotice, setDetail, inFlight, selectedIdRef],
  )
}

export function useAnimationRenderActions(base: string, docs: AnimationDocumentsController) {
  const inFlight = useRef(false)
  const selectedIdRef = useRef(docs.selectedId)
  selectedIdRef.current = docs.selectedId
  const render = useAnimationRenderAction(base, docs, inFlight, selectedIdRef)
  const verify = useAnimationVerifyAction(base, docs, inFlight, selectedIdRef)
  return { render, verify }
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
  getSelectedId: () => string
  docs: AnimationDocumentsController
  reset: () => void
}

async function runRefresh(input: RefreshInput): Promise<void> {
  const { base, templatesBase, assetsBase, getSelectedId, docs, reset } = input
  docs.setBusy('refreshing')
  docs.setError(null)
  docs.setNotice(null)
  try {
    const { recipes, templates, assets, snapshots } = await loadAnimationWorkspaceData(
      base,
      templatesBase,
      assetsBase,
    )
    docs.setRecipes(recipes)
    docs.setTemplates(templates)
    docs.setAssets(assets)
    docs.setSnapshots(snapshots)
    docs.setLoadError(null)
    const selectedId = getSelectedId()
    const nextId = nextSelectedSnapshotId(snapshots, selectedId)
    docs.setSelectedId(nextId)
    reset()
    if (nextId !== selectedId) docs.setDetail(null)
    if (nextId) await docs.loadDetail(nextId)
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
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const reset = consistency.reset
  return useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      await runRefresh({
        base,
        templatesBase,
        assetsBase,
        getSelectedId: () => selectedIdRef.current,
        docs,
        reset,
      })
    } finally {
      inFlight.current = false
    }
  }, [base, templatesBase, assetsBase, docs, reset])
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
