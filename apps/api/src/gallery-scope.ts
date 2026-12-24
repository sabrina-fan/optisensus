import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { GALLERY_FAILURES, GalleryError } from './gallery/errors.ts'
import type { GalleryParseResult } from './gallery/policy-common.ts'
import type { GalleryScope } from './gallery/types.ts'
import { TEMPLATE_FAILURES, TemplateError } from './templates/errors.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type GalleryRequestRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type GalleryProjectRequestRoute = GalleryRequestRoute & { projectId: string }

export type GalleryContext = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

export type GalleryProjectContext = GalleryContext & { projectId: string }

export type GalleryScopeDeps = {
  workbench: WorkbenchAccessService
  guard: AccessGuard
}

function fieldsOf(context: GalleryContext) {
  return {
    userId: context.userId,
    workspaceId: context.workspaceId,
    workbench: context.workbench,
  }
}

function denied(
  deps: GalleryScopeDeps,
  context: GalleryContext,
  action: string,
  error: unknown,
): AccessResult {
  if (error instanceof GalleryError) {
    const failure = GALLERY_FAILURES[error.code]
    return deps.guard.deny(
      action,
      'gallery_rule',
      { ...fieldsOf(context), code: error.code },
      { code: error.code, ...failure },
    )
  }
  if (error instanceof TemplateError) {
    const failure = TEMPLATE_FAILURES[error.code]
    return deps.guard.deny(
      action,
      'template_rule',
      { ...fieldsOf(context), code: error.code },
      { code: error.code, ...failure },
    )
  }
  throw error
}

async function authorizeCy(
  deps: GalleryScopeDeps,
  route: GalleryRequestRoute,
  action: string,
  writable: boolean,
) {
  const authorized = await deps.workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  if (authorized.workbench !== 'cy') {
    deps.guard.deny(
      action,
      'gallery_workbench_forbidden',
      {
        userId: authorized.userId,
        workspaceId: authorized.workspaceId,
        workbench: authorized.workbench,
      },
      {
        code: 'GALLERY_WORKBENCH_FORBIDDEN',
        message: GALLERY_FAILURES.GALLERY_WORKBENCH_FORBIDDEN.message,
        status: 403,
      },
    )
  }
  const context: GalleryContext = {
    userId: authorized.userId,
    workspaceId: authorized.workspaceId,
    ownerNamespace: authorized.ownerNamespace,
    workbench: 'cy',
  }
  return context
}

export async function withGalleryScope(
  deps: GalleryScopeDeps,
  route: GalleryRequestRoute,
  action: string,
  writable: boolean,
  operation: (scope: GalleryContext) => Promise<AccessResult>,
): Promise<AccessResult> {
  const context = await authorizeCy(deps, route, action, writable)
  try {
    return await operation(context)
  } catch (error) {
    return denied(deps, context, action, error)
  }
}

export async function withGalleryProjectScope(
  deps: GalleryScopeDeps,
  route: GalleryProjectRequestRoute,
  action: string,
  writable: boolean,
  operation: (scope: GalleryProjectContext) => Promise<AccessResult>,
): Promise<AccessResult> {
  const authorized = await deps.workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    writable,
  )
  if (authorized.workbench !== 'cy') {
    deps.guard.deny(
      action,
      'gallery_workbench_forbidden',
      {
        userId: authorized.userId,
        workspaceId: authorized.workspaceId,
        workbench: authorized.workbench,
      },
      {
        code: 'GALLERY_WORKBENCH_FORBIDDEN',
        message: GALLERY_FAILURES.GALLERY_WORKBENCH_FORBIDDEN.message,
        status: 403,
      },
    )
  }
  const context: GalleryProjectContext = {
    userId: authorized.userId,
    workspaceId: authorized.workspaceId,
    ownerNamespace: authorized.ownerNamespace,
    workbench: 'cy',
    projectId: authorized.project.id,
  }
  try {
    return await operation(context)
  } catch (error) {
    return denied(deps, context, action, error)
  }
}

export function parseGalleryInput<T>(
  guard: AccessGuard,
  parsed: GalleryParseResult<T>,
  context: GalleryContext,
  action: string,
): T {
  if (parsed.ok) return parsed.value
  return guard.deny(
    action,
    parsed.tampered ? 'identity_tampering' : 'invalid_gallery_input',
    fieldsOf(context),
    { code: 'INVALID_GALLERY_INPUT', message: GALLERY_FAILURES.INVALID_GALLERY_INPUT.message, status: 400 },
  )
}

export function galleryAudit(
  guard: AccessGuard,
  context: GalleryContext,
  action: string,
  fields: Readonly<Record<string, unknown>>,
): void {
  guard.log('gallery.audit', {
    outcome: 'ok',
    action,
    ...fieldsOf(context),
    ...fields,
  })
}

export function galleryScopeOf(context: GalleryContext): GalleryScope {
  return {
    workspaceId: context.workspaceId,
    ownerNamespace: context.ownerNamespace,
    workbench: 'cy',
  }
}
