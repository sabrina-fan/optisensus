import assert from 'node:assert/strict'
import type { AssetRecord, VersionLinkRecord } from '../../src/asset-records.ts'
import type { ImportExecutionDeps } from '../../src/imports-executor.ts'
import { parseImportArchive, type ParsedImportArchive } from '../../src/imports/index.ts'
import type { ImportPreflightRecord, ProjectImportRecord } from '../../src/imports-store.ts'
import { ImportStoreConflictError } from '../../src/imports-store.ts'
import { icArchive } from './imports-archive-fixtures.mts'

export const scope = {
  workspaceId: 'ws_test',
  ownerNamespace: 'ns_test',
  workbench: 'ic' as const,
}

export type Options = {
  registerError?: Error
  commitConflict?: boolean
  failCompleteCall?: number
  wrongCompleteSha?: boolean
  failAcquireHold?: boolean
  failReleaseCount?: number
  reuseImage?: boolean
}

export type Harness = {
  calls: string[]
  registered: unknown[]
  deletedAssets: unknown[]
  deletedProjects: string[]
  committed: unknown[]
  releases: string[]
  outbox: unknown[]
  holdCalls: string[]
  deletedHoldVersionIds: string[]
  parsed: ParsedImportArchive
  preflight: ImportPreflightRecord
  deps: ImportExecutionDeps
}

type HarnessState = {
  options: Options
  calls: string[]
  registered: unknown[]
  deletedAssets: unknown[]
  deletedProjects: string[]
  committed: unknown[]
  releases: string[]
  outbox: unknown[]
  holdCalls: string[]
  deletedHoldVersionIds: string[]
  releaseFailures: { remaining: number }
  uploads: Map<string, { fileName: string; contentType: string; byteSize: number }>
  counters: { upload: number; acquire: number; complete: number }
}

function successPreflight(parsed: ParsedImportArchive): ImportPreflightRecord {
  const now = '2026-12-24T00:00:00.000Z'
  return {
    id: 'ipf_test',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'ic',
    createdByUserId: 'usr_test',
    archiveSha256: parsed.archiveSha256,
    archiveByteSize: parsed.archiveByteSize,
    archiveFileName: '历史画布.zip',
    format: parsed.format.kind,
    formatVersion: parsed.format.version ?? 1,
    manifestHash: parsed.manifestHash,
    includeAccountData: false,
    status: 'processing',
    report: parsed.report,
    createdAt: now,
    updatedAt: now,
  }
}

function fakeReusable(input: { sha256: string; contentType: string; fileName: string; bytes: Buffer }): {
  asset: AssetRecord
  link: VersionLinkRecord
} {
  const asset: AssetRecord = {
    id: 'ast_existing',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: 'prj_existing',
    name: input.fileName,
    category: 'image',
    purpose: 'reference',
    status: 'active',
    currentVersionLinkId: 'alv_existing',
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  }
  const link: VersionLinkRecord = {
    id: 'alv_existing',
    assetId: 'ast_existing',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    platformVersionId: 'ver_existing',
    platformUploadId: 'upl_existing',
    sha256: input.sha256,
    byteSize: input.bytes.length,
    contentType: input.contentType,
    fileName: input.fileName,
    versionNumber: 1,
    createdAt: '2026-12-23T00:00:00.000Z',
  }
  return { asset, link }
}

function createState(options: Options): HarnessState {
  return {
    options,
    calls: [],
    registered: [],
    deletedAssets: [],
    deletedProjects: [],
    committed: [],
    releases: [],
    outbox: [],
    holdCalls: [],
    deletedHoldVersionIds: [],
    releaseFailures: { remaining: options.failReleaseCount ?? 0 },
    uploads: new Map(),
    counters: { upload: 0, acquire: 0, complete: 0 },
  }
}

function assetStoreOf(state: HarnessState, parsed: ParsedImportArchive): ImportExecutionDeps['assetStore'] {
  return {
    async findReusableImportVersion(sha256, contentType, workspaceId, ownerNamespace) {
      if (state.options.reuseImage !== true) return null
      if (workspaceId !== scope.workspaceId || ownerNamespace !== scope.ownerNamespace) return null
      const image = parsed.projects[0]?.media.find((media) => media.mimeType === 'image/png')
      if (image === undefined || image.sha256 !== sha256) return null
      if (contentType !== image.mimeType) return null
      return fakeReusable({
        sha256,
        contentType,
        fileName: image.name,
        bytes: image.data,
      })
    },
    async registerImportedAssets(input) {
      state.calls.push('registerImportedAssets')
      if (state.options.registerError) throw state.options.registerError
      state.registered.push(input)
    },
    async deleteImportedAssets(input) {
      state.calls.push('deleteImportedAssets')
      state.deletedAssets.push(input)
    },
    async enqueueReleaseOutbox(input) {
      state.calls.push(`outbox:${input.holderId}`)
      state.outbox.push(input)
      return {
        id: input.id,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        platformVersionId: input.platformVersionId,
        holderId: input.holderId,
        operation: 'release',
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        nextAttemptAt: null,
        lastErrorCode: null,
        deadLetteredAt: null,
        createdAt: '2026-12-24T00:00:00.000Z',
        updatedAt: '2026-12-24T00:00:00.000Z',
        completedAt: null,
      }
    },
  }
}

function accessStoreOf(state: HarnessState): ImportExecutionDeps['accessStore'] {
  return {
    async createProject(input) {
      state.calls.push(`createProject:${input.id}`)
      return { id: input.id, name: input.name, version: 1, updatedAt: '2026-12-24T00:00:00.000Z' }
    },
    async deleteProject(workspaceId, workbench, ownerNamespace, projectId) {
      state.calls.push(`deleteProject:${projectId}`)
      state.deletedProjects.push(projectId)
      assert.equal(workspaceId, scope.workspaceId)
      assert.equal(workbench, 'ic')
      assert.equal(ownerNamespace, scope.ownerNamespace)
      return true
    },
  }
}

function importsStoreOf(state: HarnessState): ImportExecutionDeps['importsStore'] {
  return {
    async commitImports(input) {
      state.calls.push('commitImports')
      state.committed.push(input)
      if (state.options.commitConflict === true) throw new ImportStoreConflictError('conflict')
      return input.records.map(
        (record): ProjectImportRecord => ({
          id: record.id,
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: 'ic',
          preflightId: record.preflightId,
          archiveSha256: record.archiveSha256,
          archiveByteSize: record.archiveByteSize,
          format: record.format,
          formatVersion: record.formatVersion,
          sourceProjectId: record.sourceProjectId,
          sourceVersion: record.sourceVersion,
          sourceDigest: record.sourceDigest,
          projectId: record.projectId,
          name: record.name,
          snapshot: record.snapshot,
          report: record.report,
          createdByUserId: record.createdByUserId,
          createdAt: '2026-12-24T00:00:00.000Z',
          updatedAt: '2026-12-24T00:00:00.000Z',
        }),
      )
    },
    async releasePreflight(id, releaseScope) {
      state.calls.push(`releasePreflight:${id}`)
      assert.deepEqual(releaseScope, scope)
    },
  }
}

function uploadCreateOperationsOf(
  state: HarnessState,
): Pick<ImportExecutionDeps['platform'], 'createUpload'> {
  const { counters } = state
  return {
    async createUpload(caller, input) {
      assert.equal(caller.ownerNamespace, scope.ownerNamespace)
      counters.upload += 1
      const uploadId = `upl_${counters.upload}`
      state.uploads.set(uploadId, input)
      return {
        uploadId,
        status: 'pending',
        fileName: input.fileName,
        contentType: input.contentType,
        byteSize: input.byteSize,
        retentionClass: 'original',
        partSizeBytes: 16,
        partCount: Math.ceil(input.byteSize / 16),
        uploadedParts: [],
        expiresAt: '2026-12-24T01:00:00.000Z',
        graceUntil: '2026-12-24T01:05:00.000Z',
        uploadGrant: {
          url: `http://platform.test/parts/${uploadId}`,
          method: 'PUT',
          expiresAt: '2026-12-24T01:00:00.000Z',
        },
      }
    },
  }
}

function uploadCompleteOperationsOf(
  state: HarnessState,
): Pick<ImportExecutionDeps['platform'], 'completeUpload'> {
  const { options, counters } = state
  return {
    async completeUpload(caller, uploadId, input) {
      assert.equal(caller.ownerNamespace, scope.ownerNamespace)
      counters.complete += 1
      if (options.failCompleteCall === counters.complete) {
        throw new Error('platform complete interrupted')
      }
      const upload = state.uploads.get(uploadId)
      assert.ok(upload, '上传会话应存在')
      return {
        version: {
          versionId: `ver_${uploadId}`,
          status: 'ready',
          sha256: options.wrongCompleteSha ? '0'.repeat(64) : input.sha256,
          byteSize: input.byteSize,
          contentType: upload.contentType,
          fileName: upload.fileName,
          retentionClass: 'original',
          createdAt: '2026-12-24T00:00:00.000Z',
          graceUntil: '2026-12-24T00:05:00.000Z',
          retentionUntil: '2026-12-25T00:00:00.000Z',
        },
        deduplicated: false,
      }
    },
  }
}

function holdOperationsOf(
  state: HarnessState,
): Pick<ImportExecutionDeps['platform'], 'acquireHold' | 'releaseHold'> {
  const { options, counters } = state
  return {
    async acquireHold(caller, versionId, holderId) {
      assert.equal(caller.ownerNamespace, scope.ownerNamespace)
      counters.acquire += 1
      state.calls.push(`acquireHold:${holderId}`)
      state.holdCalls.push(`${versionId}|${holderId}`)
      if (options.failAcquireHold === true && counters.acquire === 1) {
        throw new Error('hold interrupted')
      }
    },
    async releaseHold(caller, versionId, holderId) {
      assert.equal(caller.ownerNamespace, scope.ownerNamespace)
      state.calls.push(`releaseHold:${holderId}`)
      state.releases.push(`${versionId}|${holderId}`)
      state.deletedHoldVersionIds.push(versionId)
      if (state.releaseFailures.remaining > 0) {
        state.releaseFailures.remaining -= 1
        throw new Error('release interrupted')
      }
    },
  }
}

function platformOf(state: HarnessState): ImportExecutionDeps['platform'] {
  return {
    ...uploadCreateOperationsOf(state),
    ...uploadCompleteOperationsOf(state),
    ...holdOperationsOf(state),
  }
}

export function createHarness(options: Options = {}): Harness {
  const parsed = parseImportArchive(icArchive(), { workbench: 'ic', fileName: '历史画布.zip' })
  assert.equal(parsed.report.ready, true)
  const preflight = successPreflight(parsed)
  const state = createState(options)
  const deps: ImportExecutionDeps = {
    assetStore: assetStoreOf(state, parsed),
    accessStore: accessStoreOf(state),
    importsStore: importsStoreOf(state),
    platform: platformOf(state),
    async uploadPart() {
      return true
    },
  }
  return {
    calls: state.calls,
    registered: state.registered,
    deletedAssets: state.deletedAssets,
    deletedProjects: state.deletedProjects,
    committed: state.committed,
    releases: state.releases,
    outbox: state.outbox,
    holdCalls: state.holdCalls,
    deletedHoldVersionIds: state.deletedHoldVersionIds,
    parsed,
    preflight,
    deps,
  }
}

export function paramsOf(harness: Harness) {
  return {
    scope,
    userId: 'usr_test',
    preflight: harness.preflight,
    parsed: harness.parsed,
    newProjects: harness.parsed.projects,
    caller: { ownerNamespace: scope.ownerNamespace, actorId: 'usr_test' },
    uploadPart: async () => true,
  }
}
