import { uploadMediaVersion } from '../imports-upload.ts'
import type { AdapterContext } from './adapter-types.ts'
import { ownerNamespaceFor } from './types.ts'
import { deterministicId, sha256 } from './util.ts'

const fileName = 'source.pdf'
const contentType = 'application/pdf'

type SourceInput = {
  context: AdapterContext
  bookId: string
  bytes: Buffer
}

async function uploadSource({ context, bytes }: SourceInput, digest: string, ownerNamespace: string) {
  const { platform } = context.deps
  const upload = await uploadMediaVersion(
    platform,
    { ownerNamespace, actorId: context.scope.userId },
    { name: fileName, mimeType: contentType, bytes: bytes.byteLength, sha256: digest, data: bytes },
    platform.uploadPart,
    { retentionClass: 'original' },
  )
  return upload.platformVersionId
}

async function resolveSource(input: SourceInput) {
  const { context, bookId, bytes } = input
  const { asset } = context.deps
  if (!asset) return null
  const { workspaceId } = context.scope
  const ownerNamespace = ownerNamespaceFor(context.scope, 'cy')
  const digest = sha256(bytes)
  const reusable = await asset.findReusableImportVersion(digest, contentType, workspaceId, ownerNamespace)
  const versionId =
    reusable === null ? await uploadSource(input, digest, ownerNamespace) : reusable.link.platformVersionId
  const referenceId = deterministicId('ref', sha256(`${digest}:book-source-reference:${bookId}`))
  return {
    asset,
    scope: { workspaceId, ownerNamespace },
    reference: { referenceId, holderId: `ref:${referenceId}`, projectId: bookId },
    reused: reusable !== null,
    source: {
      assetId: reusable?.asset.id ?? deterministicId('ast', sha256(`${digest}:book-source`)),
      versionLinkId: reusable?.link.id ?? deterministicId('alv', sha256(`${digest}:book-source-link`)),
      versionId,
      referenceId,
      sha256: digest,
      byteSize: bytes.byteLength,
      contentType,
      fileName,
    },
  }
}

type ResolvedSource = NonNullable<Awaited<ReturnType<typeof resolveSource>>>

function registration({ scope, source, reference, reused }: ResolvedSource) {
  const { assetId, versionLinkId, versionId, sha256, byteSize } = source
  const common = { ...scope, assetId, platformVersionId: versionId }
  if (reused) return { assets: [], reusedReferences: [{ ...common, ...reference, versionLinkId }] }
  return {
    assets: [
      {
        ...common,
        projectId: reference.projectId,
        name: fileName,
        category: 'document',
        purpose: 'source',
        linkId: versionLinkId,
        platformUploadId: null,
        sha256,
        byteSize,
        contentType,
        fileName,
        references: [reference],
      },
    ],
    reusedReferences: [],
  }
}

export async function sourceAssetFor(input: SourceInput) {
  const resolved = await resolveSource(input)
  if (!resolved) return null
  const { source, scope, reference, asset } = resolved
  const { platform } = input.context.deps
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: input.context.scope.userId }
  await platform.acquireHold(caller, source.versionId, reference.holderId)
  try {
    await asset.registerImportedAssets(registration(resolved))
  } catch {
    await platform.releaseHold(caller, source.versionId, reference.holderId).catch(() => undefined)
    throw new Error('BOOK_SOURCE_REGISTRATION_FAILED')
  }
  return source
}
