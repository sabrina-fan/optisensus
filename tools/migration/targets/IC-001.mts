import { runAdapter } from '../adapter.mts'
const { CanvasProjectStore, CanvasError } = await import('../../../apps/api/src/canvas/index.ts')
type Input = { pack: unknown } | { title: string; rename: string; stale?: string }
await runAdapter((input: Input) => {
  const store = new CanvasProjectStore()
  const scope = {
    workspaceId: 'studio',
    workbench: 'ic' as const,
    ownerNamespace: 'ns_0123456789abcdef0123456789abcdef',
  }
  if ('pack' in input) {
    store.importPackage({ scope, package: input.pack })
    const archive = store.exportPackage({ scope })
    const [imported] = store.importPackage({ scope, package: JSON.parse(JSON.stringify(archive)) })
    const { name, document } = store.open({ scope, projectId: imported!.id })
    return {
      version: archive.version,
      title: name,
      nodes: document.nodes.map((n) => [
        n.id,
        n.type,
        n.metadata.groupId ?? null,
        n.metadata.storageKey ?? null,
      ]),
      links: document.edges.map((e) => [e.fromNodeId, e.fromPortId, e.toNodeId, e.toPortId]),
      viewport: document.viewport,
      digests: document.media.map((m) => [m.storageKey, m.sha256]),
    }
  }
  const original = store.create({ scope, name: input.title })
  const first = { scope, projectId: original.id }
  const duplicate = store.copy({ ...first, name: input.title, expectedVersion: original.version })
  const second = { scope, projectId: duplicate.id }
  const before = store.list({ scope }).map((p) => p.name)
  const renamed = store.rename({ ...second, name: input.rename, expectedVersion: duplicate.version })
  function read(projectId: string) {
    const p = store.open({ scope, projectId })
    return [p.name, p.version]
  }
  if (input.stale !== undefined) {
    try {
      store.rename({ ...second, name: input.stale, expectedVersion: duplicate.version })
    } catch (error) {
      if (!(error instanceof CanvasError && error.code === 'CANVAS_VERSION_CONFLICT')) throw error
      return { error: error.code, copy: read(duplicate.id), original: read(original.id) }
    }
  }
  const copy = read(duplicate.id)
  const deleted = store.softDelete({ ...second, expectedVersion: renamed.version })
  return {
    distinct: duplicate.id !== original.id,
    before,
    copy,
    deleted: deleted.status,
    remaining: store.list({ scope }).map((p) => p.name),
    original: read(original.id),
  }
})
