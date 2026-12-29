import type { AssetPanelData, IntegrationScope, VersionView } from '../../../lib/integration-types.ts'
import type { ProjectSummary, WorkbenchEntry, WorkspaceEntry } from '../../../lib/workbench-model.ts'

export type InitialSelection = {
  workspaceId?: string
  workbench?: string
  projectId?: string
}

export type IntegrationUser = { id: string; name: string; email: string }

export type IntegrationSelection = {
  workspace: WorkspaceEntry
  workbench: WorkbenchEntry
  project: ProjectSummary
}

function pickWorkspace(workspaces: WorkspaceEntry[], id: string | undefined): WorkspaceEntry | undefined {
  const candidates = workspaces.filter((workspace) => workspace.workbenches.length > 0)
  return id === undefined ? candidates[0] : candidates.find((workspace) => workspace.id === id)
}

function pickWorkbench(workspace: WorkspaceEntry, value: string | undefined): WorkbenchEntry | undefined {
  if (value !== undefined) {
    return workspace.workbenches.find((entry) => entry.workbench === value)
  }
  return workspace.workbenches[0]
}

function pickProject(workbench: WorkbenchEntry, id: string | undefined): ProjectSummary | undefined {
  return id === undefined ? workbench.projects[0] : workbench.projects.find((project) => project.id === id)
}

export function resolveSelection(
  workspaces: WorkspaceEntry[],
  initial: InitialSelection,
): IntegrationSelection | undefined {
  const workspace = pickWorkspace(workspaces, initial.workspaceId)
  if (!workspace) return undefined
  const workbench = pickWorkbench(workspace, initial.workbench)
  if (!workbench) return undefined
  const project = pickProject(workbench, initial.projectId)
  return project ? { workspace, workbench, project } : undefined
}

export function latestVersion(detail: AssetPanelData['detail']): VersionView | undefined {
  return detail?.versions.at(-1)
}

export function intentKeyFor(scope: IntegrationScope, assetId: string, versionId: string): string {
  return JSON.stringify([scope.workspaceId, scope.workbench, scope.projectId, assetId, versionId])
}
