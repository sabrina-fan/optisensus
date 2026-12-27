import { isRecord } from '../mp-005-contract.js'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { cleanupSandboxScratch, createSandboxScratch } from '../render/scratch.js'
import { checkHypit } from '../hypit/svrun.js'
import type { MediaRequest, Outcome } from './media-action.js'
import { checkFiles } from './media-scenes.js'
import { deniedMedia, identifier, invalidMedia } from './media.js'

function mimePrefix(type: string) {
  return (type === 'panorama' ? 'image' : type) + '/'
}

export async function asset(req: MediaRequest, id: string, kinds: string[]) {
  const { canvas, scope, services, allowedNodeIds } = req
  const node = canvas.document.nodes.find((item) => item.id === id)
  if (
    !allowedNodeIds.includes(id) ||
    !node ||
    !kinds.includes(node.type) ||
    node.metadata.status !== 'success'
  )
    return deniedMedia()
  const media = canvas.document.media.find((item) => item.storageKey === node.metadata.storageKey)
  const ref = node.metadata.assetReference
  if (!media || !isRecord(ref)) return deniedMedia()
  const sample = await resolveAuthorizedSample(
    await services.assets.store(),
    scope,
    identifier(ref.assetId),
    identifier(ref.versionId),
  )
  if (
    !sample.mediaType.startsWith(mimePrefix(node.type)) ||
    media.sha256 !== sample.digest ||
    media.mimeType !== sample.mediaType
  )
    deniedMedia()
  req.binding.assets.push({ nodeId: id, assetId: identifier(ref.assetId), versionId: sample.assetVersionId })
  return { ...sample, assetId: identifier(ref.assetId) }
}
export function imageBindings(images: unknown) {
  if (!images || typeof images !== 'object' || Array.isArray(images)) return invalidMedia()
  const entries = Object.entries(images)
  if (entries.length > 8) return invalidMedia()
  return entries.map(([name, id]) => {
    if (!/^[\w-]+\.(png|jpe?g|webp)$/u.test(name)) return invalidMedia()
    return { name, id: identifier(id) }
  })
}
export async function checkMarkup(req: MediaRequest): Promise<Outcome> {
  const { args, services, scope } = req
  const scratch = await createSandboxScratch()
  try {
    const save = (name: string, data: Buffer | string) =>
      writeFile(join(scratch.workDir, name), data, { flag: 'wx' })
    for (const { name, content } of checkFiles(args)) await save(name, content)
    for (const { name, id } of imageBindings(req.options.images)) {
      const sample = await asset(req, id, ['image'])
      const { bytes, version } = await services.platform.downloadInput(
        services.platform.callerOf(scope),
        sample.assetVersionId,
        'POPOST_MEDIA_INVALID',
      )
      if (version.sha256 !== sample.digest) deniedMedia()
      await save(name, bytes)
    }
    const result = checkHypit(join(scratch.workDir, identifier(args.entryFile)), {
      projectDir: scratch.workDir,
    })
    if (!result.ok) return { status: 'failed', code: result.diagnostic.code }
    const { sourceKind } = result
    return {
      status: 'succeeded',
      sourceKind,
      checkOnly: true,
      outputs: sourceKind === 'author' ? result.outputCount : result.targetCount,
    }
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}
