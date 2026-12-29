'use client'

import { useRouter } from 'next/navigation.js'
import { post, selectVideoModel, type Project } from '../../../../../../lib/hypit.ts'
import { saveHypitPopostHandoff } from '../../../../../../lib/hypit-popost-handoff.ts'
import { useAnalysis } from './use-analysis.ts'
import { useDraft, type DraftController } from './use-draft.ts'
import { useGeneration as useGenerationState } from './use-generation.ts'
import { useSource } from './use-source.ts'

type Push = (href: string) => void

function saveCanvas(project: Project, state: DraftController, canvasId: string): Promise<void> {
  const { draft, items, action, reload } = state
  const source = draft.source
  const plan = draft.plan
  if (!source || !plan) return Promise.resolve()
  const result = draft.task?.result
  const canvas = items.canvases.find((item) => item.id === canvasId)
  return action('正在写入画布', async (operation) => {
    const response = await post<{ canvas: { name: string } }>(project, 'canvas', {
      ...plan,
      source,
      canvasId,
      expectedVersion: canvas?.version,
      result: result && { assetId: result.assetId, versionId: result.version.versionId },
    })
    if (!operation.isActive()) return
    operation.show('已写入画布 · ' + response.canvas.name)
    await reload(operation.isActive)
  }).then(() => undefined)
}

function openPopostHandoff(project: Project, state: DraftController, push: Push): void {
  const { draft, items } = state
  const script = draft.brief || draft.plan?.brief || ''
  const sourceAsset = items.assets.find((asset) => asset.id === draft.source?.assetId)
  const handoff = crypto.randomUUID()
  saveHypitPopostHandoff(
    window.sessionStorage,
    { workspaceId: project.workspaceId, projectId: project.projectId, session: project.storageKey, handoff },
    {
      script,
      ...(draft.source ? { sourceVersionId: draft.source.versionId } : {}),
      ...(sourceAsset ? { sourceName: sourceAsset.name } : {}),
    },
  )
  const query = new URLSearchParams({ workspaceId: project.workspaceId, from: 'hypit', handoff })
  push(`/workbench/ic/projects/${encodeURIComponent(project.projectId)}/popost?${query}`)
}

export function useStudio(project: Project) {
  const router = useRouter()
  const draftState = useDraft(project)
  const generation = useGenerationState(project, draftState)
  const source = useSource(project, draftState)
  const analysis = useAnalysis(project, draftState)
  const { draft, items, patch } = draftState

  function patchPrompt(prompt: string) {
    if (draft.plan) patch({ plan: { ...draft.plan, prompt }, task: null })
  }

  return {
    ...draftState,
    ...generation,
    ...source,
    ...analysis,
    patchPrompt,
    selectModel: (model: string) => patch(selectVideoModel(draft, items, model)),
    setRatio: (ratio: string) => patch({ ratio, task: null }),
    setVideoSeconds: (videoSeconds: number | null) => patch({ videoSeconds, task: null }),
    setReference: (reference: boolean) => patch({ reference, task: null }),
    save: (canvasId: string) => saveCanvas(project, draftState, canvasId),
    openPopost: () => openPopostHandoff(project, draftState, (href) => router.push(href)),
  }
}

export type StudioController = ReturnType<typeof useStudio>
