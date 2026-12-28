import { parseCanvasDocument } from './document.ts'
import type { CanvasDocument, CanvasJson, CanvasJsonObject, CanvasNode } from './types.ts'

type NodeReferenceSet = { mediaKeys: Set<string>; references: Set<string> }

function findAssetId(node: CanvasNode, referenceId: string): string {
  let assetId = ''
  for (const field of ['assetReference', 'sourceAssetReference'] as const) {
    const reference = node.metadata[field]
    if (!reference || typeof reference !== 'object' || Array.isArray(reference)) continue
    if (reference.referenceId === referenceId && typeof reference.assetId === 'string') {
      assetId = reference.assetId
    }
  }
  return assetId
}

function addCandidateReference(
  candidates: Map<string, { assetId: string; mediaKeys: Set<string> }>,
  node: CanvasNode,
  referenceId: string,
  mediaKeys: ReadonlySet<string>,
): void {
  const candidate = candidates.get(referenceId) ?? { assetId: '', mediaKeys: new Set<string>() }
  const assetId = findAssetId(node, referenceId)
  if (assetId) candidate.assetId = assetId
  for (const key of mediaKeys) candidate.mediaKeys.add(key)
  candidates.set(referenceId, candidate)
}

function collectCandidates(
  changedNodes: readonly CanvasNode[],
): Map<string, { assetId: string; mediaKeys: Set<string> }> {
  const candidates = new Map<string, { assetId: string; mediaKeys: Set<string> }>()
  for (const node of changedNodes) {
    const refs = collectNodeRefs(node)
    for (const referenceId of refs.references) {
      addCandidateReference(candidates, node, referenceId, refs.mediaKeys)
    }
  }
  return candidates
}

function resourceIdentity(node: CanvasNode): string {
  const refs = collectNodeRefs(node)
  const importRequestId =
    typeof node.metadata.importRequestId === 'string' ? node.metadata.importRequestId : ''
  return JSON.stringify([
    node.type,
    importRequestId,
    [...refs.mediaKeys].sort(),
    [...refs.references].sort(),
    referenceIdentity(node.metadata.assetReference),
    referenceIdentity(node.metadata.sourceAssetReference),
  ])
}

function collectNestedStorageKeys(value: unknown, addKey: (key: unknown) => void): void {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    addKey((item as CanvasJsonObject).storageKey)
  }
}

function collectEditRefs(node: CanvasNode, addKey: (key: unknown) => void): void {
  const videoEdit = node.metadata.videoEdit
  if (typeof videoEdit === 'object' && videoEdit !== null && !Array.isArray(videoEdit)) {
    addKey((videoEdit as CanvasJsonObject).storageKey)
  }
  const directorProject = node.metadata.directorProject
  if (typeof directorProject === 'object' && directorProject !== null && !Array.isArray(directorProject)) {
    collectNestedStorageKeys((directorProject as CanvasJsonObject).assets, addKey)
  }
  collectNestedStorageKeys(node.metadata.sourceAssets, addKey)
}

export function collectNodeRefs(node: CanvasNode): NodeReferenceSet {
  const mediaKeys = new Set<string>()
  const references = new Set<string>()
  const addKey = (value: unknown): void => {
    if (typeof value === 'string' && value.length > 0) mediaKeys.add(value)
  }
  addKey(node.metadata.storageKey)
  addKey(node.metadata.sourceStorageKey)
  addKey(node.metadata.originalStorageKey)
  collectEditRefs(node, addKey)
  const addRef = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return
    const referenceId = (value as CanvasJsonObject).referenceId
    if (typeof referenceId === 'string' && referenceId.length > 0) references.add(referenceId)
  }
  addRef(node.metadata.assetReference)
  addRef(node.metadata.sourceAssetReference)
  return { mediaKeys, references }
}

export function collectReferenceMedia(deletedRefs: readonly NodeReferenceSet[]): Map<string, Set<string>> {
  const refMedia = new Map<string, Set<string>>()
  for (const refs of deletedRefs) {
    for (const reference of refs.references) {
      const keys = refMedia.get(reference) ?? new Set<string>()
      for (const key of refs.mediaKeys) keys.add(key)
      refMedia.set(reference, keys)
    }
  }
  return refMedia
}

export function classifyAssetReferences(
  refMedia: ReadonlyMap<string, Set<string>>,
  remainingAssetRefs: ReadonlySet<string>,
  usedMedia: ReadonlySet<string>,
): { protectedAssetReferences: string[]; releasedAssetReferences: string[] } {
  const protectedRefs: string[] = []
  const releasedRefs: string[] = []
  for (const [reference, keys] of refMedia) {
    const stillUsed = remainingAssetRefs.has(reference) || [...keys].some((key) => usedMedia.has(key))
    if (stillUsed) protectedRefs.push(reference)
    else releasedRefs.push(reference)
  }
  return { protectedAssetReferences: protectedRefs.sort(), releasedAssetReferences: releasedRefs.sort() }
}

function referenceIdentity(value: CanvasJson | undefined): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  return ['assetId', 'versionLinkId', 'referenceId', 'versionId']
    .map((key) => {
      const field = (value as CanvasJsonObject)[key]
      return typeof field === 'string' ? field : ''
    })
    .join(':')
}

function changedCanvasNodes(previous: CanvasDocument, next: CanvasDocument): CanvasNode[] {
  const nextById = new Map(next.nodes.map((node) => [node.id, node]))
  return previous.nodes.filter((node) => {
    const current = nextById.get(node.id)
    return !current || resourceIdentity(node) !== resourceIdentity(current)
  })
}

type CanvasReleasedAssetReference = {
  referenceId: string
  assetId: string
  mediaKeys: string[]
}

export type CanvasResourceDiff = {
  changedNodeIds: string[]
  releasedAssetReferences: CanvasReleasedAssetReference[]
}

export function diffCanvasNodeResources(previousInput: unknown, nextInput: unknown): CanvasResourceDiff {
  const previous = parseCanvasDocument(previousInput)
  const next = parseCanvasDocument(nextInput)
  const changedNodes = changedCanvasNodes(previous, next)
  const nextRefs = next.nodes.map(collectNodeRefs)
  const usedMedia = new Set(nextRefs.flatMap((entry) => [...entry.mediaKeys]))
  const remainingAssetRefs = new Set(nextRefs.flatMap((entry) => [...entry.references]))
  const releasedAssetReferences: CanvasReleasedAssetReference[] = []
  for (const [referenceId, candidate] of collectCandidates(changedNodes)) {
    if (remainingAssetRefs.has(referenceId) || !candidate.assetId) continue
    if ([...candidate.mediaKeys].some((key) => usedMedia.has(key))) continue
    releasedAssetReferences.push({
      referenceId,
      assetId: candidate.assetId,
      mediaKeys: [...candidate.mediaKeys].sort(),
    })
  }
  return {
    changedNodeIds: changedNodes.map((node) => node.id).sort(),
    releasedAssetReferences: releasedAssetReferences.sort((left, right) =>
      left.referenceId.localeCompare(right.referenceId),
    ),
  }
}
