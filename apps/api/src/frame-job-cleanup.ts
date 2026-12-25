import { AccessError } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import { isRecord } from './task-service-shared.js'
import type { TaskMediaGateway } from './task-media.gateway.js'
import type { TaskStore } from './task-store.js'

import { classifyCleanupObject, type CleanupEntry, type CleanupRole } from './frame-job-cleanup-policy.js'

type CleanupDeps = {
  readonly store: TaskStore
  readonly scope: TaskScope
  readonly task: TaskRecord
  readonly gateway: TaskMediaGateway
  readonly assetStore: AssetStore
  readonly platform: PlatformAssetsClient
}

type KnownVersion = { readonly known: boolean; readonly retentionClass?: string }

type RegisteredObjects = {
  readonly registered: Set<string>
  readonly source: Set<string>
}

function stringField(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined
  const field = value[key]
  return typeof field === 'string' && field.length > 0 ? field : undefined
}

function sourceObjectsOf(task: TaskRecord): Set<string> {
  return new Set([task.sourceVersionId, task.sourceObjectVersion].filter((item) => item.length > 0))
}

function outputObjectsOf(task: TaskRecord): Set<string> {
  const objects = new Set<string>()
  const objectVersion = stringField(task.outputJson, 'objectVersion')
  if (objectVersion !== undefined) objects.add(objectVersion)
  const registration = isRecord(task.outputJson) ? task.outputJson.registration : undefined
  const platformVersionId = stringField(registration, 'platformVersionId')
  if (platformVersionId !== undefined) objects.add(platformVersionId)
  return objects
}

async function registeredObjectsOf(deps: CleanupDeps): Promise<RegisteredObjects> {
  const { task } = deps
  const source = sourceObjectsOf(task)
  const registered = outputObjectsOf(task)
  const assets = await deps.assetStore.assetsForProject(task.projectId, task.workspaceId, task.ownerNamespace)
  for (const asset of assets) {
    const links = await deps.assetStore.versionLinksForAsset(asset.id, task.workspaceId, task.ownerNamespace)
    for (const link of links) registered.add(link.platformVersionId)
  }
  return { registered, source }
}

async function knownVersion(deps: CleanupDeps, objectVersion: string): Promise<KnownVersion> {
  try {
    const version = await deps.platform.getVersion(
      { ownerNamespace: deps.task.ownerNamespace, actorId: deps.task.createdByUserId },
      objectVersion,
    )
    return { known: true, retentionClass: version.retentionClass }
  } catch (error) {
    if (error instanceof AccessError) return { known: false }
    throw error
  }
}

async function lateOutputVersion(deps: CleanupDeps): Promise<string | undefined> {
  if (deps.task.executionId === null) return undefined
  const got = await deps.gateway.get(deps.task)
  if (got.kind !== 'found') return undefined
  const output = got.execution.output
  return stringField(output, 'objectVersion')
}

async function entryForVersion(
  deps: CleanupDeps,
  objectVersion: string,
  objects: RegisteredObjects,
  late: string | undefined,
): Promise<CleanupEntry> {
  if (objects.source.has(objectVersion)) {
    return classifyCleanupObject({
      objectVersion,
      role: 'source_original',
      registered: false,
      held: false,
      platformKnown: true,
    })
  }
  const registered = objects.registered.has(objectVersion)
  const role: CleanupRole = registered
    ? 'registered_output'
    : late === objectVersion
      ? 'late_output'
      : 'unknown'
  if (registered) {
    return classifyCleanupObject({
      objectVersion,
      role,
      registered: true,
      held: true,
      platformKnown: true,
    })
  }
  const version = await knownVersion(deps, objectVersion)
  return classifyCleanupObject({
    objectVersion,
    role,
    registered: false,
    held: false,
    platformKnown: version.known,
    ...(version.retentionClass === undefined ? {} : { retentionClass: version.retentionClass }),
  })
}

async function collectEntries(deps: CleanupDeps): Promise<CleanupEntry[]> {
  const objects = await registeredObjectsOf(deps)
  const late = await lateOutputVersion(deps)
  const versions = new Set<string>([...objects.source, ...objects.registered])
  if (late !== undefined) versions.add(late)
  const entries: CleanupEntry[] = []
  for (const objectVersion of versions) {
    entries.push(await entryForVersion(deps, objectVersion, objects, late))
  }
  return entries
}

function entriesSignature(entries: readonly CleanupEntry[]): string {
  return entries
    .map((entry) =>
      [
        entry.objectVersion,
        entry.role,
        entry.registered,
        entry.held,
        entry.platformKnown,
        entry.retentionClass ?? '',
        entry.decision,
        entry.retain,
        entry.cleanupEligible,
        entry.reason,
      ].join('|'),
    )
    .sort()
    .join('\n')
}

function recordedSignature(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined
  const before = payload.before
  if (!Array.isArray(before)) return undefined
  return entriesSignature(before as CleanupEntry[])
}

export async function recordFrameCleanup(deps: CleanupDeps): Promise<void> {
  const existingEvents = await deps.store.listEvents(deps.scope, deps.task.id, 0)
  const existing = existingEvents.filter((event) => event.type === 'frame.cleanup_recorded')
  const now = new Date()
  const entries = await collectEntries(deps)
  if (existing.length > 0) {
    const last = existing.at(-1)!
    if (recordedSignature(last.payload) === entriesSignature(entries)) return
  }
  const before = entries
  const after = entries.map((entry) => ({ ...entry }))
  const cleanup = {
    mode: 'manifest_only',
    platformDeleteSupported: false,
    delegate: 'platform_retention',
    eligible: entries.filter((entry) => entry.cleanupEligible).map((entry) => entry.objectVersion),
    retained: entries.filter((entry) => entry.retain).map((entry) => entry.objectVersion),
    isolated: entries.filter((entry) => entry.decision !== 'retain').map((entry) => entry.objectVersion),
    deleted: [],
  }
  await deps.store.transaction(async (tx) => {
    await tx.insertEvent(
      deps.scope,
      deps.task.id,
      'frame.cleanup_recorded',
      {
        jobId: deps.task.id,
        executionId: deps.task.executionId,
        revision: existing.length + 1,
        recordedAt: now.toISOString(),
        before,
        after,
        cleanup,
      },
      now,
    )
  })
}
