import type { WorkbenchAccessService } from '../workbench-access.service.js'
import type { ImageWorkflowRuntime } from './runtime.js'
import { ImageWorkflowError } from './shared.js'

export type ImageWorkflowRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

export async function authorizeImageWorkflow(
  workbench: WorkbenchAccessService,
  route: ImageWorkflowRoute,
  action: string,
  writable: boolean,
): Promise<ImageWorkflowRuntime> {
  const authorized = await workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    writable,
  )
  if (authorized.workbench !== 'ic') {
    throw new ImageWorkflowError('IMAGE_WORKFLOW_WORKBENCH_FORBIDDEN', '图片工作流仅属于无限画布工作台')
  }
  return {
    scope: {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      projectId: authorized.project.id,
    },
    cookieHeader: route.cookieHeader,
    userId: authorized.userId,
  }
}

export function imageWorkflowModelRoute(runtime: ImageWorkflowRuntime): {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
} {
  return {
    workspaceId: runtime.scope.workspaceId,
    workbench: 'ic',
    projectId: runtime.scope.projectId,
    cookieHeader: runtime.cookieHeader,
  }
}
