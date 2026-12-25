import { defaultDraft } from '../../../../../../lib/popost-model.ts'
import type {
  PopostDetail,
  PopostDownloadGrant,
  PopostDraft,
  PopostEngine,
  PopostEngineId,
  PopostProject,
  PopostRender,
} from '../../../../../../lib/popost-types.ts'

export type PopostAction = {
  state: 'idle' | 'running' | 'succeeded' | 'failed'
  label: string
  message: string
  code: string | null
}

export type PopostGrantState = { renderId: string; grant: PopostDownloadGrant }

export type PopostWorkspaceState = {
  loading: boolean
  error: string | null
  engines: PopostEngine[]
  projects: PopostProject[]
  detail: PopostDetail | null
  draft: PopostDraft
  engine: PopostEngineId
  action: PopostAction
  previewUrl: string | null
  previewRenderId: string | null
  inspectRenderId: string | null
  grant: PopostGrantState | null
}

const IDLE_ACTION: PopostAction = { state: 'idle', label: '', message: '', code: null }

function initialAction(): PopostAction {
  return { ...IDLE_ACTION }
}

export function latestInspectable(detail: PopostDetail | null): string | null {
  if (!detail) return null
  const succeeded = detail.renders.filter((render) => render.status === 'succeeded')
  const last = succeeded[succeeded.length - 1] ?? detail.renders[detail.renders.length - 1]
  return last?.renderId ?? null
}

export function mergedRender(detail: PopostDetail, created: PopostRender): PopostRender {
  return detail.renders.find((entry) => entry.renderId === created.renderId) ?? created
}

export function initialWorkspaceState(): PopostWorkspaceState {
  return {
    loading: true,
    error: null,
    engines: [],
    projects: [],
    detail: null,
    draft: defaultDraft(),
    engine: 'self',
    action: initialAction(),
    previewUrl: null,
    previewRenderId: null,
    inspectRenderId: null,
    grant: null,
  }
}
