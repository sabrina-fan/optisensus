import { ManuscriptError, MANUSCRIPT_FAILURES, type ManuscriptErrorCode } from './manuscript/errors.js'
import type { ManuscriptScope } from './manuscript/types.js'
import type { LibraryRoute } from './library-http-support.js'

export type ManuscriptRoute = LibraryRoute

export type ManuscriptHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
}

export type ManuscriptFailure = { status: number; message: string; reason: string }

export function manuscriptFailureOf(code: ManuscriptErrorCode): ManuscriptFailure {
  const failure = MANUSCRIPT_FAILURES[code]
  return { status: failure.status, message: failure.message, reason: code.toLowerCase() }
}

export function manuscriptScopeOf(scope: ManuscriptHttpScope): ManuscriptScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function staleManuscriptRevisionError(): ManuscriptError {
  return new ManuscriptError('MANUSCRIPT_REVISION_STALE', '原稿已更新，请重新打开后修改。')
}
