'use client'

import { latestRenderOf } from '../../../../../../lib/animation-model.ts'
import {
  useAnimationRefresh,
  useAnimationRenderActions,
  useConsistencyRunner,
  useSnapshotCreation,
  useSnapshotSelection,
} from './use-animation-actions.ts'
import { useAnimationConsistency, useAutoAnimationConsistency } from './use-animation-consistency.ts'
import { useAnimationDocuments } from './use-animation-store.ts'

export function useAnimationWorkspace(base: string, templatesBase: string, assetsBase: string) {
  const docs = useAnimationDocuments(base, templatesBase, assetsBase)
  const consistency = useAnimationConsistency(base)
  useAutoAnimationConsistency(docs.selectedId, docs.detail, consistency)

  const selectSnapshot = useSnapshotSelection(docs, consistency)
  const create = useSnapshotCreation(base, docs, consistency)
  const { render, verify } = useAnimationRenderActions(base, docs)
  const refresh = useAnimationRefresh(base, templatesBase, assetsBase, docs, consistency)
  const runConsistency = useConsistencyRunner(docs, consistency)
  const preview = docs.detail ? latestRenderOf(docs.detail.renders, 'preview') : undefined
  const final = docs.detail ? latestRenderOf(docs.detail.renders, 'final') : undefined

  return {
    ...docs,
    selectSnapshot,
    create,
    render,
    verify,
    refresh,
    runConsistency,
    consistency: consistency.consistency,
    consistencyState: consistency.state,
    consistencyError: consistency.error,
    preview,
    final,
  }
}
