import { useEffect, useState } from 'react'
import { useIcGenerationPrompt } from '../../../lib/use-ic-generation-prompt.ts'
import { nodeScope, savedSystem, type NodeRun } from './canvas-node-client.ts'

function useSavedSystem(scope: string, visionProject: string) {
  const [loaded, setLoaded] = useState<{ scope: string; value?: string | null; error?: string }>()
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const value = await savedSystem(scope, visionProject)
        if (active) setLoaded({ scope, value })
      } catch {
        if (active) setLoaded({ scope, error: '无法核对原单，请检查登录状态和浏览器存储' })
      }
    }
    if (scope) void load()
    return () => {
      active = false
    }
  }, [scope, visionProject])
  return loaded?.scope === scope ? loaded : undefined
}

export function useNodePrompt(
  context: Omit<NodeRun, 'profile'>,
  profile: NodeRun['profile'] | undefined,
  kind: string,
  body: Record<string, unknown> | undefined,
) {
  const system = useIcGenerationPrompt(context.workspaceId, kind)
  const candidate =
    profile && system.value !== undefined
      ? { ...context, profile, workspacePrompt: system.value, verifyPrompt: system.verify }
      : undefined
  const saved = useOrderSnapshot(candidate, kind, body)
  return promptSelection(candidate, system, saved)
}

function useOrderSnapshot(
  candidate: NodeRun | undefined,
  kind: string,
  body: Record<string, unknown> | undefined,
) {
  const scope = candidate && body ? JSON.stringify(nodeScope(candidate, body)) : ''
  const visionProject = kind === 'text' && body?.references && candidate ? candidate.projectId : ''
  return useSavedSystem(scope, visionProject)
}

function promptSelection(
  candidate: NodeRun | undefined,
  system: ReturnType<typeof useIcGenerationPrompt>,
  saved: ReturnType<typeof useSavedSystem>,
) {
  const issue = selectionIssue(system, saved)
  if (!candidate || saved?.value === undefined) return { run: undefined, effectiveSystem: '', issue }
  const effectiveSystem = chosenSystem(saved.value, system.value, candidate.systemPrompt)
  return { run: { ...candidate, previewSystem: effectiveSystem }, effectiveSystem, issue }
}

function selectionIssue(
  system: ReturnType<typeof useIcGenerationPrompt>,
  saved: ReturnType<typeof useSavedSystem>,
) {
  return system.error || saved?.error
}

function chosenSystem(
  saved: string | null | undefined,
  configured: string | undefined,
  explicit: string | undefined,
) {
  if (saved !== null && saved !== undefined) return saved
  if (configured !== undefined && configured !== '') return configured
  return explicit?.trim() ?? ''
}
