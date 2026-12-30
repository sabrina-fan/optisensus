import { Inject, Injectable } from '@nestjs/common'
import { isIdentifier, type AccessResult } from './access-policy.ts'
import { IdentityService } from './identity.service.ts'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.ts'
import { ImportsDatabaseService } from './imports-database.service.ts'
import type { ImportsRoute } from './imports.service.ts'
import {
  bundleFields,
  bundleHash,
  bundleTitle,
  bundleVersion,
  conflictBundle,
  invalidBundle,
  missingBundle,
  unsafeContent,
} from './imports/bundle-policy.ts'
import { bundleResponse, readBundle } from './imports/bundle-files.ts'
import { reviewBundle } from './imports/bundle-review.ts'
import { isRecord } from './imports/util.ts'

type AdminAction = 'preflight' | 'publish' | 'withdraw' | 'report' | 'history'
type ReadAction = { id?: string; media?: string; range: string | undefined }
type WriteAction = 'copy' | 'save'
const success = (body: unknown, status = 200): AccessResult => ({ status, body })

@Injectable()
export class BundleService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
    @Inject(ImportsDatabaseService) private readonly database: ImportsDatabaseService,
  ) {}

  async sharedCyStyles(scope: AuthorizedWorkbenchScope, sourceKey?: string) {
    if (scope.workbench !== 'cy' || !this.identity.accessDatabaseUrls().importsUrl) return []
    const { bundles } = await this.database.store()
    return bundles.sharedCyStyles(scope, sourceKey)
  }

  async sharedCySounds(
    scope: AuthorizedWorkbenchScope,
    kinds: ReadonlySet<string>,
    ids?: ReadonlySet<string>,
  ) {
    if (scope.workbench !== 'cy' || !scope.canWrite || !this.identity.accessDatabaseUrls().importsUrl)
      return []
    const { bundles } = await this.database.store()
    const rows = await bundles.list(scope)
    const sounds = []
    for (const row of rows) {
      if (!sharedEffectRow(row, kinds, ids)) continue
      const item = await bundles.item(scope, row.id)
      if (!sharedEffectRow(item, kinds) || item.version !== row.version) continue
      const sound = reviewedSound(item, kinds)
      if (sound) sounds.push(sound)
    }
    return sounds
  }

  private async inspect(release: string) {
    const manifest = await readBundle(release)
    const target = manifest.targetUserId
    const bound =
      target !== null && (await this.identity.findUsersByIds([target])).some((u) => u.id === target)
    return reviewBundle(release, manifest, bound)
  }

  async admin(cookie: string | undefined, action: AdminAction, input: unknown): Promise<AccessResult> {
    const { user } = await this.identity.requirePlatformAdminSession(cookie)
    if (action === 'preflight') {
      const { release } = bundleFields(input, ['release'])
      return success((await this.inspect(bundleHash(release))).report)
    }
    const { bundles } = await this.database.store()
    if (action === 'history') return success({ batches: await bundles.batches() })
    if (action === 'report') return success(await bundles.report(bundleHash(input)))
    if (action === 'withdraw') return success(await bundles.withdraw(bundleHash(input), user.id))
    const body = bundleFields(input, ['release', 'digest', 'targetUserId'])
    const review = await this.inspect(bundleHash(body.release))
    const { report } = review
    if (
      body.digest !== report.digest ||
      body.targetUserId !== report.targetUserId ||
      report.counts.failed ||
      !review.entries.length
    )
      conflictBundle()
    const replayed = await bundles.publish(review, user.id)
    return success({ ...report, status: 'active', replayed }, replayed ? 200 : 201)
  }

  async read(route: ImportsRoute, action: ReadAction): Promise<AccessResult> {
    const scope = await this.access.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'read_bundles',
    )
    const { bundles } = await this.database.store()
    if (!action.id) return success({ items: await bundles.list(scope), canWrite: scope.canWrite })
    const item = await bundles.item(scope, action.id)
    if (!action.media) return success({ item })
    const asset = item.media.find((m) => m.key === action.media)
    if (!asset) missingBundle()
    return bundleResponse(asset, action.range)
  }

  async write(route: ImportsRoute, action: WriteAction, id: string, body: unknown): Promise<AccessResult> {
    const scope = await this.access.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      'copy_bundle',
      true,
    )
    const { bundles } = await this.database.store()
    if (action === 'copy') {
      const { requestId } = bundleFields(body, ['requestId'])
      if (!isIdentifier(requestId)) invalidBundle()
      return success({ item: await bundles.copy(scope, id, requestId) })
    }
    const edit = bundleFields(body, ['title', 'payload', 'expectedRevision'])
    if (!isRecord(edit.payload) || unsafeContent(edit)) invalidBundle()
    const item = await bundles.edit(scope, id, {
      title: bundleTitle(edit.title),
      payload: edit.payload,
      expectedRevision: bundleVersion(edit.expectedRevision),
    })
    return success({ item })
  }
}

type SoundItem = Awaited<ReturnType<ReturnType<typeof import('./bundle-store.ts').bundleOperations>['item']>>
function sharedEffectRow(
  row: Omit<SoundItem, 'media' | 'payload'>,
  kinds: ReadonlySet<string>,
  ids?: ReadonlySet<string>,
) {
  if (
    row.source !== 'cy' ||
    row.kind !== 'cy-sound' ||
    row.visibility !== 'shared' ||
    !row.mediaCount ||
    row.revision !== 0
  )
    return false
  if (ids && !ids.has(row.id)) return false
  const family = /^library\.([a-z]+)-[a-f0-9]{15}\.wav$/u.exec(row.key)?.[1]
  return !family || kinds.has(family)
}
function approvedMetadata(payload: unknown, kinds: ReadonlySet<string>) {
  if (!isRecord(payload)) return null
  const { kind, role, license, author, source, seconds } = payload
  if (role !== 'effect' || license !== 'CC0-1.0' || typeof kind !== 'string' || !kinds.has(kind)) return null
  if (typeof author !== 'string' || typeof source !== 'string') return null
  return {
    kind,
    author: author.trim(),
    source: source.trim(),
    seconds: typeof seconds === 'number' ? seconds : null,
  }
}
function reviewedSound(item: SoundItem, kinds: ReadonlySet<string>) {
  const audio = item.media.find((m) => m.key === 'audio' && m.visibility === 'shared')
  if (!audio || audio.bytes > 4 * 1024 * 1024 || !['audio/wav', 'audio/mpeg'].includes(audio.contentType))
    return null
  const info = approvedMetadata(item.payload, kinds)
  if (!info || !info.author || info.author.length > 120 || !info.source || info.source.length > 200)
    return null
  return {
    id: item.id,
    key: item.key,
    version: item.version,
    ...info,
    audio,
    read: () => bundleResponse(audio, undefined),
  }
}
