import { createHash, randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { requestDigestOf } from './observability-records.js'
import { ScriptPairingContextService } from './script-pairing-context.service.js'
import type { ScriptPairingHttpScope, ScriptPairingRoute } from './script-pairing-http-support.js'
import { scriptPairingScopeOf } from './script-pairing-http-support.js'
import { validateScriptFileName, validateVideoFileName } from './script-pairing/matching.js'
import {
  parseAddScriptBody,
  parseAddVideoBody,
  parseChoiceBody,
  parseManuscriptBody,
  parseRenameScriptBody,
} from './script-pairing/policy.js'
import type { ScriptDocumentRecord, ScriptPairingVideoRecord } from './script-pairing/types.js'
import type { ScriptPairingStore } from './script-pairing-store.js'
import { boardResult, failureOf, invalidInput, resolveVideoAsset } from './script-pairing-service-shared.js'

function checkedVideoName(raw: string): { fileName: string; stem: string } {
  const checked = validateVideoFileName(raw)
  if (!checked.ok) {
    throw failureOf(
      checked.reason === 'unsupported' ? 'SCRIPT_PAIRING_VIDEO_UNSUPPORTED' : 'SCRIPT_PAIRING_INVALID_INPUT',
    )
  }
  return checked.value
}

function checkedScriptName(raw: string): { fileName: string; stem: string; format: 'txt' | 'md' } {
  const checked = validateScriptFileName(raw)
  if (!checked.ok) {
    throw failureOf(
      checked.reason === 'unsupported' ? 'SCRIPT_PAIRING_SCRIPT_UNSUPPORTED' : 'SCRIPT_PAIRING_INVALID_INPUT',
    )
  }
  return checked.value
}

@Injectable()
export class ScriptPairingHttpService {
  constructor(@Inject(ScriptPairingContextService) private readonly context: ScriptPairingContextService) {}

  board(route: ScriptPairingRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_script_pairing_board', false, async (scope) => {
      const store = await this.context.store()
      return boardResult(store, scope, 200)
    })
  }

  addVideo(route: ScriptPairingRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'add_script_pairing_video', true, async (scope) => {
      const started = Date.now()
      const parsed = parseAddVideoBody(body)
      if (!parsed.ok) invalidInput()
      const name = checkedVideoName(parsed.value.fileName)
      const store = await this.context.store()
      const assets = await this.context.assetStore()
      const link = await resolveVideoAsset(assets, scope, parsed.value)
      const pairingScope = scriptPairingScopeOf(scope)
      if (await store.findVideoByFileName(pairingScope, name.fileName)) {
        throw failureOf('SCRIPT_PAIRING_VIDEO_DUPLICATE')
      }
      const now = new Date().toISOString()
      const record: ScriptPairingVideoRecord = {
        id: `spv_${randomUUID()}`,
        scope: pairingScope,
        assetId: parsed.value.assetId,
        versionId: link.platformVersionId,
        fileName: name.fileName,
        stem: name.stem,
        sha256: link.sha256,
        byteSize: link.byteSize,
        contentType: link.contentType,
        choice: 'auto',
        scriptId: null,
        manuscriptText: null,
        createdByUserId: scope.userId,
        createdAt: now,
        updatedAt: now,
      }
      const stored = await store.createVideo(record)
      await this.auditVideo(scope, 'add_script_pairing_video', stored, body, started)
      return boardResult(store, scope, 201)
    })
  }

  private auditVideo(
    scope: ScriptPairingHttpScope,
    action: string,
    stored: ScriptPairingVideoRecord,
    body: unknown,
    started: number,
  ): Promise<void> {
    return this.context.audit(scope, action, {
      resourceType: 'script_pairing_video',
      resourceId: stored.id,
      requestDigest: requestDigestOf(body),
      resultSummary: {
        fileName: stored.fileName,
        stem: stored.stem,
        assetId: stored.assetId,
        versionId: stored.versionId,
        sha256: stored.sha256,
        byteSize: stored.byteSize,
      },
      durationMs: Date.now() - started,
    })
  }

  addScript(route: ScriptPairingRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'add_script_pairing_script', true, async (scope) => {
      const started = Date.now()
      const parsed = parseAddScriptBody(body)
      if (!parsed.ok) invalidInput()
      const name = checkedScriptName(parsed.value.fileName)
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      if (await store.findDocumentByFileName(pairingScope, name.fileName)) {
        throw failureOf('SCRIPT_PAIRING_SCRIPT_DUPLICATE')
      }
      const now = new Date().toISOString()
      const bytes = Buffer.from(parsed.value.content, 'utf8')
      const record: ScriptDocumentRecord = {
        id: `spd_${randomUUID()}`,
        scope: pairingScope,
        fileName: name.fileName,
        stem: name.stem,
        format: name.format,
        content: parsed.value.content,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        byteSize: bytes.byteLength,
        createdByUserId: scope.userId,
        createdAt: now,
        updatedAt: now,
      }
      const stored = await store.createDocument(record)
      await this.auditScript(scope, 'add_script_pairing_script', stored, {
        digestBody: body,
        started,
      })
      return boardResult(store, scope, 201)
    })
  }

  private auditScript(
    scope: ScriptPairingHttpScope,
    action: string,
    stored: ScriptDocumentRecord,
    input: { digestBody?: unknown; started: number; extra?: Record<string, unknown> },
  ): Promise<void> {
    return this.context.audit(scope, action, {
      resourceType: 'script_pairing_script',
      resourceId: stored.id,
      ...(input.digestBody === undefined ? {} : { requestDigest: requestDigestOf(input.digestBody) }),
      resultSummary: {
        fileName: stored.fileName,
        stem: stored.stem,
        format: stored.format,
        sha256: stored.sha256,
        byteSize: stored.byteSize,
        ...input.extra,
      },
      durationMs: Date.now() - input.started,
    })
  }

  renameScript(route: ScriptPairingRoute, scriptId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'rename_script_pairing_script', true, async (scope) => {
      const started = Date.now()
      const parsed = parseRenameScriptBody(body)
      if (!parsed.ok) invalidInput()
      const name = checkedScriptName(parsed.value.fileName)
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const existing = await store.findDocument(pairingScope, scriptId)
      if (!existing) throw failureOf('SCRIPT_PAIRING_SCRIPT_NOT_FOUND')
      if (name.fileName !== existing.fileName) {
        if (await store.findDocumentByFileName(pairingScope, name.fileName)) {
          throw failureOf('SCRIPT_PAIRING_SCRIPT_DUPLICATE')
        }
      }
      const updated = await store.updateDocument(pairingScope, existing.id, {
        fileName: name.fileName,
        stem: name.stem,
        format: name.format,
        updatedAt: new Date().toISOString(),
      })
      if (!updated) throw failureOf('SCRIPT_PAIRING_SCRIPT_NOT_FOUND')
      await this.auditScript(scope, 'rename_script_pairing_script', updated, {
        digestBody: body,
        started,
        extra: {
          fromFileName: existing.fileName,
          toFileName: updated.fileName,
          fromStem: existing.stem,
          toStem: updated.stem,
        },
      })
      return boardResult(store, scope, 200)
    })
  }

  removeScript(route: ScriptPairingRoute, scriptId: string): Promise<AccessResult> {
    return this.context.run(route, 'remove_script_pairing_script', true, async (scope) => {
      const started = Date.now()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const existing = await store.findDocument(pairingScope, scriptId)
      if (!existing) throw failureOf('SCRIPT_PAIRING_SCRIPT_NOT_FOUND')
      const videos = await store.listVideos(pairingScope)
      if (videos.some((video) => video.scriptId === existing.id)) {
        throw failureOf('SCRIPT_PAIRING_SCRIPT_IN_USE')
      }
      await store.deleteDocument(pairingScope, existing.id)
      await this.auditScript(scope, 'remove_script_pairing_script', existing, { started })
      return boardResult(store, scope, 200)
    })
  }

  setChoice(route: ScriptPairingRoute, videoId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'choose_script_pairing', true, async (scope) => {
      const started = Date.now()
      const parsed = parseChoiceBody(body)
      if (!parsed.ok) invalidInput()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const video = await store.findVideo(pairingScope, videoId)
      if (!video) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      const scriptId = await this.choiceScriptId(store, pairingScope, video, parsed.value)
      const updated = await store.updateVideo(pairingScope, video.id, {
        choice: parsed.value.choice,
        scriptId,
        updatedAt: new Date().toISOString(),
      })
      if (!updated) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      await this.auditVideo(scope, 'choose_script_pairing', updated, body, started)
      return boardResult(store, scope, 200)
    })
  }

  private async choiceScriptId(
    store: ScriptPairingStore,
    pairingScope: ReturnType<typeof scriptPairingScopeOf>,
    video: ScriptPairingVideoRecord,
    choice: { choice: 'auto' | 'none' | 'script'; scriptId?: string },
  ): Promise<string | null> {
    if (choice.choice !== 'script') return null
    const script = await store.findDocument(pairingScope, choice.scriptId ?? '')
    if (!script || script.stem !== video.stem) {
      throw failureOf('SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE')
    }
    return script.id
  }

  saveManuscript(route: ScriptPairingRoute, videoId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'save_script_pairing_manuscript', true, async (scope) => {
      const started = Date.now()
      const parsed = parseManuscriptBody(body)
      if (!parsed.ok) invalidInput()
      const store = await this.context.store()
      const pairingScope = scriptPairingScopeOf(scope)
      const video = await store.findVideo(pairingScope, videoId)
      if (!video) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      const updated = await store.updateVideo(pairingScope, video.id, {
        manuscriptText: parsed.value.text,
        updatedAt: new Date().toISOString(),
      })
      if (!updated) throw failureOf('SCRIPT_PAIRING_VIDEO_NOT_FOUND')
      await this.auditVideo(scope, 'save_script_pairing_manuscript', updated, body, started)
      return boardResult(store, scope, 200)
    })
  }
}
