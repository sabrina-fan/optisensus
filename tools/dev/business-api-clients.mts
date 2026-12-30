import { chain, index, type Definition } from './business-api-client-index.mts'
import { checkRequests } from './business-api-coverage-requests.mts'
import { matches } from './business-api-probes.mts'

type Catalog = Record<string, string[]>
type Endpoint = { client: string; method: string; path: string }
type Trace = Endpoint & { via?: 'url' | 'anchor' }
type Audit = {
  files: Map<string, string>
  trace: Trace[]
  errors: string[]
  sources: Record<string, string[]>
  dependencies: Record<string, string[]>
  review: string[]
  directGrants: Set<string>
  mapped: Set<Definition>
  missingClients: Map<string, Definition[]>
}

type Operation = {
  client: string
  definitions: Definition[]
  declared: Endpoint[]
  factory: boolean
}

const verb = /^(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/u
// 这些公共封装的请求按实际发送端登记。只允许调用链上已有清单的委托。
const delegates = new Set([
  'ic.hypit.post',
  'cy.bookCreation.requestCreation',
  'jm.tasks.requestNarration',
  'jm.downloads.prepareRoundRecordDownload',
  'jm.save.prepareNarrationSave',
  'jm.save.saveNarrationForm',
])

const dynamicClients = new Set([
  'ic.canvasMedia.previewBase',
  'cy.frameStudio.studioSourceVideoUrl',
  'shared.workspace.readSession',
  'shared.accessGuard.installAccessGuard',
  'jm.narration.openNarrationSession.check',
  'jm.presets.jmPresetClient.run',
  'jm.presets.jmPresetClient.mediaURL',
  'shared.bundles.bundleClient.mediaURL',
])

const base = new Set([
  'api',
  'workbench',
  'workspaces',
  'workbenches',
  'projects',
  'ic',
  'cy',
  'jm',
  'books',
  'models',
  'generate',
  'assets',
  'edits',
  'image-workflows',
  'builds',
  'frame-jobs',
  'drafts',
  'deliveries',
])

function* operations(
  { groups, definitions }: ReturnType<typeof index>,
  catalog: Catalog,
  factories: Catalog,
  rows: Endpoint[],
) {
  for (const [group, names] of Object.entries(catalog)) {
    for (const name of names) {
      const factory = group + '.' + name
      for (const member of factories[factory] ?? ['']) {
        const client = member ? factory + '.' + member : factory
        const root = groups.get(group) + '#' + name
        const start = member && definitions.has(root + '.' + member) ? root + '.' + member : root
        const declared = rows.filter((row) => row.client === client)
        yield { client, definitions: chain(definitions, start), declared, factory: !!factories[factory] }
      }
    }
  }
}

function recordSources(state: Audit, operation: Operation) {
  const { client, definitions, declared } = operation
  const requests = definitions.filter((entry) => entry.network)
  state.dependencies[client] = definitions.map((entry) => entry.path + ':' + entry.line)
  const grant = (entry: { method: string | undefined; path: string }) =>
    entry.method === 'GET' && entry.path === '{grantUrl}'
  if (declared.some(grant) && definitions.some((entry) => entry.direct.some(grant)))
    state.directGrants.add(client)
  const origins = [...definitions.slice(0, 1), ...requests].map((entry) => entry.path + ':' + entry.line)
  state.sources[client] = [...new Set(origins)]
  if (!declared.length && requests.length) state.missingClients.set(client, definitions)
  if (declared.length) for (const entry of definitions) state.mapped.add(entry)
  if (requests.length) return true
  if (declared.length) checkDynamicClient(state, operation)
  return false
}

function checkDynamicClient(state: Audit, operation: Operation) {
  const { client, factory } = operation
  if (!dynamicClients.has(client) && !factory) state.errors.push('找不到请求实现 ' + client)
  state.review.push(client + ' 动态调用或嵌入')
}

function checkPath(state: Audit, row: Endpoint, own: Definition, literals: string[]) {
  const { client } = row
  const parts = row.path.split(/[/?&=]/u).filter((part) => part && !part.includes('{'))
  const missing = parts.filter(
    (part) => !literals.some((str) => str.includes(part)) && !state.files.get(own.path)?.includes(part),
  )
  if (missing.length) {
    if (
      missing.some((part) => !base.has(part)) &&
      !(own.parameterFetch && state.trace.some((item) => !item.via && matches(row, item))) &&
      !['cy.referenceProposal.visionRequest', 'shared.models.fetchModelCapabilities'].includes(client)
    )
      state.errors.push('路径不符 ' + client + ' ' + missing.join(','))
    state.review.push(client + ' 路径由调用方提供 ' + missing.join(','))
  }
  const urls = literals.filter((literal) => /^\/api\/.+[^/]$/u.test(literal))
  if (urls.length === 1 && !row.path.includes('{') && !urls.includes(row.path))
    state.errors.push('路径不符 ' + client + ' ' + row.path)
}

function missingMethod(row: Endpoint, methods: Set<string>, hasVerb: boolean, declared: Endpoint[]) {
  if (row.method !== 'GET') return !methods.has(row.method)
  return hasVerb && !methods.has('GET') && !declared.some((item) => item.method !== 'GET')
}

function checkOperation(state: Audit, operation: Operation) {
  const { client, definitions, declared } = operation
  if (!recordSources(state, operation)) return
  const literals = definitions.flatMap((entry) => entry.strings)
  const methods = new Set(literals.filter((literal) => verb.test(literal)))
  const own = definitions[0]!
  const explicit = own.strings.some((literal) => verb.test(literal))
  for (const { path, method } of own.direct)
    if (!declared.some((row) => row.path === path && (!method || method === row.method)))
      state.errors.push('未登记请求 ' + client + ' ' + (method ?? '') + ' ' + path)
  for (const row of declared) {
    if (row.path.startsWith('{')) continue
    if (missingMethod(row, methods, explicit, declared))
      state.errors.push('动词待核 ' + client + ' ' + row.method)
    checkPath(state, row, own, literals)
  }
}

function checkDelegates({ missingClients, sources, errors, review, mapped }: Audit) {
  for (const [client, deps] of missingClients) {
    if (
      (delegates.has(client) ||
        /^jm\.narration\.createNarrationApi\.(?:list|task|save|segments|plan|apply|budget|generation|check|submit|finals|readGrant)$/u.test(
          client,
        )) &&
      deps.some((d) => d.network && mapped.has(d))
    ) {
      review.push(client + ' 委托发送')
    } else errors.push('未登记客户端 ' + client + ' ' + sources[client]?.join(','))
  }
}

function checkUnmapped({ mapped, errors, review, files }: Audit, definitions: Map<string, Definition>) {
  for (const [key, def] of definitions) {
    if (!def.network || mapped.has(def) || key.split('#')[1]?.includes('.')) continue
    if (def.direct.length) {
      errors.push('未登记请求 ' + key + ' ' + def.direct.map((r) => r.path).join(','))
      continue
    }
    try {
      const checked = checkRequests(def.path, files.get(def.path)!)
      if (!checked.length) errors.push('未关联请求 ' + key)
      for (const item of checked) review.push(item.path + ':' + item.line + ' ' + item.kind)
    } catch (error) {
      errors.push(String(error))
    }
  }
}

export function auditClients(
  files: Map<string, string>,
  catalog: Catalog,
  factories: Catalog,
  rows: Endpoint[],
  trace: Trace[] = [],
) {
  const registry = index(files)
  const state: Audit = {
    files,
    trace,
    errors: [],
    sources: {},
    dependencies: {},
    review: [],
    directGrants: new Set(),
    mapped: new Set(),
    missingClients: new Map(),
  }
  for (const operation of operations(registry, catalog, factories, rows)) checkOperation(state, operation)
  checkDelegates(state)
  checkUnmapped(state, registry.definitions)
  const { errors, sources, dependencies, review, directGrants } = state
  return { errors: [...new Set(errors)], sources, dependencies, review: [...new Set(review)], directGrants }
}
