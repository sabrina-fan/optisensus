import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmLibraryRoute } from './jm-access.js'
import {
  createLibrary as createLibraryOp,
  deleteLibrary as deleteLibraryOp,
  getLibrary as getLibraryOp,
  listActiveLibraries,
  listDeletedLibraries,
  renameLibrary as renameLibraryOp,
  restoreLibrary as restoreLibraryOp,
  setDefaultLibrary as setDefaultLibraryOp,
} from './jm/library.ops.js'
import { issueLibraryReadGrant } from './jm/media.ops.js'
import { drainOutbox } from './jm/outbox.js'
import {
  parseCreateLibraryBody,
  parseCreateUploadBody,
  parseDeleteLibraryBody,
  parseEmptyBody,
  parseJm,
  parseReadGrantBody,
  parseRenameLibraryBody,
  parseSetDefaultBody,
  parseUploadCompleteBody,
} from './jm/policy.js'
import { requireMediaRole } from './jm/ops-shared.js'
import {
  completeUpload as completeUploadOp,
  createUpload as createUploadOp,
  renewUploadGrant as renewUploadGrantOp,
} from './jm/upload.ops.js'

export type { JmLibraryRoute, JmProjectRoute } from './jm-access.js'

@Injectable()
export class JmService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async listLibraries(route: JmLibraryRoute): Promise<AccessResult> {
    return this.access.withLibraryScope(route, 'list_jm_libraries', false, async (context, deps) => {
      const result = await listActiveLibraries(deps, context)
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async createLibrary(route: JmLibraryRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_library'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateLibraryBody(body))
      await this.access.assertAllowedProjects(context, input.authorization.allowedProjects)
      const library = await createLibraryOp(deps, context, input)
      this.access.audit(action, context, { libraryId: library.id })
      return { status: 201, body: { status: 'ok', library } }
    })
  }

  async listTrash(route: JmLibraryRoute): Promise<AccessResult> {
    return this.access.withLibraryScope(route, 'list_jm_trash', false, async (context, deps) => {
      const libraries = await listDeletedLibraries(deps, context)
      return { status: 200, body: { status: 'ok', libraries } }
    })
  }

  async getLibrary(route: JmLibraryRoute, libraryId: string): Promise<AccessResult> {
    return this.access.withLibraryScope(route, 'read_jm_library', false, async (context, deps) => {
      const library = await getLibraryOp(deps, context, libraryId)
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async renameLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'rename_jm_library'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      const name = parseJm(parseRenameLibraryBody(body))
      const library = await renameLibraryOp(deps, context, libraryId, name)
      await drainOutbox(deps, context)
      this.access.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async deleteLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'delete_jm_library'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseDeleteLibraryBody(body))
      const library = await deleteLibraryOp(deps, context, libraryId)
      await drainOutbox(deps, context)
      this.access.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async restoreLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'restore_jm_library'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const library = await restoreLibraryOp(deps, context, libraryId)
      this.access.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async setDefaultLibrary(route: JmLibraryRoute, body: unknown): Promise<AccessResult> {
    const action = 'set_default_jm_library'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      const libraryId = parseJm(parseSetDefaultBody(body))
      const defaultLibraryId = await setDefaultLibraryOp(deps, context, libraryId)
      this.access.audit(action, context, { defaultLibraryId })
      return { status: 200, body: { status: 'ok', defaultLibraryId } }
    })
  }

  async createUpload(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_library_upload'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateUploadBody(body))
      const upload = await createUploadOp(deps, context, libraryId, input)
      this.access.audit(action, context, {
        libraryId,
        uploadId: upload.uploadId,
        role: upload.role,
      })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async renewUploadGrant(
    route: JmLibraryRoute,
    libraryId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'renew_jm_library_upload_grant'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const upload = await renewUploadGrantOp(deps, context, libraryId, uploadId)
      this.access.audit(action, context, { libraryId, uploadId: upload.uploadId })
      return { status: 200, body: { status: 'ok', upload } }
    })
  }

  async completeUpload(
    route: JmLibraryRoute,
    libraryId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_library_upload'
    return this.access.withLibraryScope(route, action, true, async (context, deps) => {
      const sha256 = parseJm(parseUploadCompleteBody(body))
      const outcome = await completeUploadOp(deps, context, libraryId, uploadId, sha256)
      this.access.audit(action, context, {
        libraryId,
        uploadId: outcome.upload.uploadId,
        role: outcome.upload.role,
        created: outcome.created,
      })
      return {
        status: outcome.created ? 201 : 200,
        body: { status: 'ok', library: outcome.library, upload: outcome.upload },
      }
    })
  }

  async issueLibraryReadGrant(
    route: JmLibraryRoute,
    libraryId: string,
    role: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_library_read_grant'
    return this.access.withLibraryScope(route, action, false, async (context, deps) => {
      const mediaRole = requireMediaRole(role)
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueLibraryReadGrant(deps, context, libraryId, mediaRole, purpose)
      this.access.audit(action, context, { libraryId, role: mediaRole, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
