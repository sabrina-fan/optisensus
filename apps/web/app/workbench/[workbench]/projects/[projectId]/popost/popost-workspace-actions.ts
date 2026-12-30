import { moveScene } from '../../../../../../lib/ic/popost/scenes.ts'
import { confirmPopost } from '../../../../../../lib/ic-dub.ts'
import type { SetStateAction } from 'react'
import {
  createPopostDownloadGrant,
  createPopostProject,
  createPopostRender,
  fetchPopostDetail,
  fetchPopostProjects,
  retryPopostRender,
  updatePopostProject,
} from '../../../../../../lib/popost-client.ts'
import {
  createInputOf,
  draftOfDetail,
  formatBytes,
  manifestFacts,
  patchInputOf,
  requestKeyOf,
  shortDigest,
} from '../../../../../../lib/popost-model.ts'
import type {
  PopostDraft,
  PopostEngineId,
  PopostRender,
  PopostScene,
  PopostSpec,
  PopostVoice,
} from '../../../../../../lib/popost-types.ts'
import { latestInspectable, mergedRender, type PopostWorkspaceState } from './popost-workspace-state.ts'

export type PopostWorkspaceCore = {
  base: string
  state: PopostWorkspaceState
  read: () => PopostWorkspaceState
  setState: (update: SetStateAction<PopostWorkspaceState>) => boolean
  createRequestKey: () => string
  resetCreateRequestKey: () => void
  clearPreview: () => void
  loadPreview: (render: PopostRender, isActive: () => boolean) => Promise<void>
  run: (label: string, task: (operation: PopostOperation) => Promise<string>) => Promise<boolean>
}

export type PopostOperation = {
  isActive: () => boolean
  read: () => PopostWorkspaceState
  setState: (update: SetStateAction<PopostWorkspaceState>) => boolean
}

function openProjectAction(core: PopostWorkspaceCore, popostId: string): Promise<boolean> {
  return core.run('打开工程', async (operation) => {
    core.clearPreview()
    operation.setState((current) => ({
      ...current,
      detail: null,
      mutedChoice: null,
      previewRenderId: null,
      inspectRenderId: null,
      grant: null,
      error: null,
    }))
    const detail = await fetchPopostDetail(core.base, popostId)
    if (!operation.isActive()) return ''
    const inspectRenderId = latestInspectable(detail)
    operation.setState((current) => ({
      ...current,
      detail,
      transfer: null,
      draft: draftOfDetail(detail),
      inspectRenderId,
    }))
    return '已打开工程「' + detail.project.name + '」'
  })
}

function createProjectAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('创建工程', async (operation) => {
    const current = operation.read()
    const result = await createPopostProject(core.base, createInputOf(current.draft, core.createRequestKey()))
    if (!operation.isActive()) return ''
    let warning = ''
    try {
      current.transfer?.clear()
    } catch {
      warning = '本地交接草稿未能清除。'
    }
    core.resetCreateRequestKey()
    core.clearPreview()
    operation.setState((prev) => ({
      ...prev,
      projects: [
        result.project,
        ...prev.projects.filter((item) => item.popostId !== result.project.popostId),
      ],
      transfer: null,
      error: warning || null,
      detail: result,
      draft: draftOfDetail(result),
      previewRenderId: null,
      inspectRenderId: null,
      grant: null,
    }))
    if (!operation.isActive()) return ''
    try {
      const projects = await fetchPopostProjects(core.base)
      if (operation.isActive()) operation.setState((prev) => ({ ...prev, projects }))
    } catch {
      if (operation.isActive())
        operation.setState((prev) => ({
          ...prev,
          error: '工程已保存，列表刷新失败，请重新加载。' + warning,
        }))
    }
    return result.reused
      ? `已复用工程「${result.project.name}」v${result.project.latestVersion}`
      : `已创建工程「${result.project.name}」v1，快照 ${shortDigest(result.version.snapshotDigest, 12)}`
  })
}

function saveProjectAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('保存新版本', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const detail = await updatePopostProject(
      core.base,
      current.detail.project.popostId,
      patchInputOf(current.detail, current.draft),
    )
    if (!operation.isActive()) return ''
    const projects = await fetchPopostProjects(core.base)
    if (!operation.isActive()) return ''
    core.clearPreview()
    operation.setState((prev) => ({
      ...prev,
      projects,
      detail,
      draft: draftOfDetail(detail),
      previewRenderId: null,
      grant: null,
      inspectRenderId: null,
    }))
    return `已保存 v${detail.project.latestVersion}，快照摘要 ${shortDigest(detail.version.snapshotDigest, 12)}`
  })
}

function refreshDetailAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('刷新工程', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const detail = await fetchPopostDetail(core.base, current.detail.project.popostId)
    if (!operation.isActive()) return ''
    operation.setState((prev) => ({
      ...prev,
      detail,
      draft: draftOfDetail(detail),
      inspectRenderId: prev.inspectRenderId ?? latestInspectable(detail),
    }))
    return `已刷新到 v${detail.project.latestVersion}`
  })
}

function createPreviewAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('生成预览', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const result = await createPopostRender(core.base, popostId, 'preview', {
      requestKey: requestKeyOf('preview'),
      engine: current.engine,
      version: current.detail.version.version,
    })
    if (!operation.isActive()) return ''
    const detail = await fetchPopostDetail(core.base, popostId)
    if (!operation.isActive()) return ''
    const render = mergedRender(detail, result.render)
    operation.setState((prev) => ({
      ...prev,
      detail,
      previewRenderId: render.renderId,
      inspectRenderId: render.renderId,
      grant: null,
    }))
    await core.loadPreview(render, operation.isActive)
    if (!operation.isActive()) return ''
    const facts = manifestFacts(render.manifest)
    return `预览完成（${render.engine}），${facts.scenes.length} 个镜头 ${facts.frames} 帧 / ${facts.durationSeconds} 秒`
  })
}

function createRenderAction(core: PopostWorkspaceCore): Promise<boolean> {
  return core.run('整片渲染', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const result = await createPopostRender(core.base, popostId, 'render', {
      requestKey: requestKeyOf('render'),
      engine: current.engine,
      version: current.detail.version.version,
    })
    if (!operation.isActive()) return ''
    const detail = await fetchPopostDetail(core.base, popostId)
    if (!operation.isActive()) return ''
    const render = mergedRender(detail, result.render)
    operation.setState((prev) => ({
      ...prev,
      detail,
      inspectRenderId: render.renderId,
      grant: null,
    }))
    return `整片渲染完成（${render.engine}）v${render.version}，成片摘要 ${shortDigest(render.outputSha256, 12)} · ${formatBytes(render.outputBytes)}`
  })
}

function retryRenderAction(core: PopostWorkspaceCore, renderId: string): Promise<boolean> {
  return core.run('重试渲染', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const popostId = current.detail.project.popostId
    const previous = current.detail.renders.find((entry) => entry.renderId === renderId)
    if (!previous) throw new Error('找不到待重试的渲染记录，请刷新工程。')
    const render = await retryPopostRender(core.base, popostId, previous)
    if (!operation.isActive()) return ''
    const detail = await fetchPopostDetail(core.base, popostId)
    if (!operation.isActive()) return ''
    operation.setState((prev) => ({
      ...prev,
      detail,
      inspectRenderId: renderId,
      grant: null,
    }))
    return `重试成功（第 ${render.attempt} 次尝试），成片摘要 ${shortDigest(render.outputSha256, 12)}`
  })
}

function requestGrantAction(core: PopostWorkspaceCore, renderId: string): Promise<boolean> {
  return core.run('申请下载授权', async (operation) => {
    const current = operation.read()
    if (!current.detail) throw new Error('请先创建或选择场景工程')
    const grant = await createPopostDownloadGrant(core.base, current.detail.project.popostId, renderId)
    if (!operation.isActive()) return ''
    operation.setState((prev) => ({ ...prev, grant: { renderId, grant } }))
    return `已签发下载授权 ${grant.fileName}（${formatBytes(grant.bytes)}，sha256 ${shortDigest(grant.sha256, 12)}）`
  })
}

function defaultFirstScene(): PopostScene {
  return {
    heading: '开场',
    body: '第一镜上传配音',
    narration: null,
    seconds: 1,
    visualVersionId: null,
    audioVersionId: null,
  }
}

function patchScene(spec: PopostSpec, index: number, patch: Partial<PopostScene>): PopostSpec {
  const scenes = spec.scenes.map((scene, position) => (position === index ? { ...scene, ...patch } : scene))
  return { ...spec, scenes }
}

function sceneAction(core: PopostWorkspaceCore, mutate: (spec: PopostSpec) => PopostSpec): void {
  core.setState((current) => {
    const spec = mutate(current.draft.spec)
    return { ...current, draft: { ...current.draft, spec } }
  })
}

// The last choice belongs to this editor only. It must never enter a muted snapshot or handoff.
function toggleNarration(core: PopostWorkspaceCore, enabled: boolean) {
  core.setState((current) => {
    const { draft } = current
    const { voice } = draft.spec
    if (enabled === voice.enabled) return current
    const choice = enabled ? current.mutedChoice : { voice: null, profileKey: null }
    const next = { ...voice, ...choice, enabled }
    return {
      ...current,
      mutedChoice: enabled ? null : { voice: voice.voice, profileKey: voice.profileKey },
      draft: { ...draft, spec: { ...draft.spec, voice: next } },
    }
  })
}

function importDraft(core: PopostWorkspaceCore, draft: PopostDraft, split = false) {
  core.resetCreateRequestKey()
  core.clearPreview()
  core.setState((current) => ({
    ...current,
    detail: null,
    mutedChoice: split ? current.mutedChoice : null,
    draft,
    previewRenderId: null,
    grant: null,
    inspectRenderId: null,
    action: {
      state: 'succeeded',
      label: split ? '拆分文案' : '导入工程',
      message: split ? '已按文案拆分，请创建工程保存新编排。' : '已导入分镜草稿，请创建工程保存。',
      code: null,
    },
  }))
}

function arrangeScenes(core: PopostWorkspaceCore, index: number, direction: -1 | 1) {
  const { draft, action } = core.read()
  if (action.state === 'running') return false
  const scenes = moveScene(draft.spec.scenes, index, direction)
  if (scenes === draft.spec.scenes) return false
  core.clearPreview()
  return core.setState((current) => ({
    ...current,
    draft: { ...draft, spec: { ...draft.spec, scenes } },
    previewRenderId: null,
    inspectRenderId: null,
    grant: null,
  }))
}

function splitDraft(core: PopostWorkspaceCore, scenes: PopostScene[]) {
  const { draft, action } = core.read()
  if (action.state === 'running') return
  importDraft(core, { ...draft, spec: { ...draft.spec, scenes } }, true)
}

export function createPopostActions(core: PopostWorkspaceCore) {
  function confirmVersion(version?: number) {
    const detail = core.read().detail
    const spec = detail?.version.spec
    if (!spec) return false
    if (version !== undefined && version !== detail?.version.version)
      return window.confirm('重试历史版本可能产生检测、分离和旁白费用，确认继续？')
    return confirmPopost(spec)
  }
  return {
    splitDraft: (scenes: PopostScene[]) => splitDraft(core, scenes),
    moveScene: (index: number, direction: -1 | 1) => arrangeScenes(core, index, direction),
    importDraft: (draft: PopostDraft) => importDraft(core, draft),
    openProject: (popostId: string) => openProjectAction(core, popostId),
    createProject: () => createProjectAction(core),
    saveProject: () => saveProjectAction(core),
    refreshDetail: () => refreshDetailAction(core),
    createPreview: () => (confirmVersion() ? createPreviewAction(core) : Promise.resolve(false)),
    createRender: () => (confirmVersion() ? createRenderAction(core) : Promise.resolve(false)),
    retryRender: (renderId: string) =>
      confirmVersion(core.read().detail?.renders.find((r) => r.renderId === renderId)?.version)
        ? retryRenderAction(core, renderId)
        : Promise.resolve(false),
    requestGrant: (renderId: string) => requestGrantAction(core, renderId),
    selectEngine: (engine: PopostEngineId) => core.setState((current) => ({ ...current, engine })),
    selectRender: (renderId: string) =>
      core.setState((current) => ({ ...current, inspectRenderId: renderId })),
    renameProject: (name: string) =>
      core.setState((current) => ({ ...current, draft: { ...current.draft, name } })),
    updateDub: (dub: PopostSpec['dub']) =>
      sceneAction(core, (spec) => {
        const next = { ...spec }
        if (dub) next.dub = dub
        else delete next.dub
        return next
      }),
    updateSpec: (patch: Partial<PopostSpec>) =>
      sceneAction(core, (spec) => {
        const next = { ...spec, ...patch }
        if (next.format === 'graphic') delete next.dub
        return next
      }),
    toggleNarration: (enabled: boolean) => toggleNarration(core, enabled),
    updateVoice: (patch: Partial<PopostVoice>) =>
      sceneAction(core, (spec) => ({ ...spec, voice: { ...spec.voice, ...patch } })),
    updateScene: (index: number, patch: Partial<PopostScene>) =>
      sceneAction(core, (spec) => patchScene(spec, index, patch)),
    addScene: () =>
      sceneAction(core, (spec) =>
        spec.scenes.length >= 12 ? spec : { ...spec, scenes: [...spec.scenes, defaultFirstScene()] },
      ),
    removeScene: (index: number) =>
      sceneAction(core, (spec) =>
        spec.scenes.length <= 1
          ? spec
          : { ...spec, scenes: spec.scenes.filter((_, position) => position !== index) },
      ),
  }
}
