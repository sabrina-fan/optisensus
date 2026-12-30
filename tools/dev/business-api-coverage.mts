import assert from 'node:assert/strict'
import { realpathSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

type Catalog = Record<string, string[]>
type Feature = { id: string; groups: string[] }
export type Operation = {
  features: string[]
  operation: string
  entry: string
  client: string
  method: string
  path: string
  test: string
  kind: 'api' | 'local' | 'server' | 'pending' | 'gap'
  reason?: string
  mediaLine?: number
}

function checkFile(path: string, test: boolean) {
  if (!path) return
  const pattern = test
    ? /^(?:apps|tools|packages|modules)\/.+\.(?:test|spec)\.[cm]?[jt]sx?$/u
    : /^apps\/web\/(?:app|lib)\/.+\.[cm]?[jt]sx?$/u
  assert(pattern.test(path) && !/(?:\\|\/\.{0,2}\/)/u.test(path), path)
  assert(realpathSync(path) === resolve(path) && statSync(path).isFile(), path)
}

function checkFeatures(row: Operation, location: string) {
  assert(
    Array.isArray(row.features) && row.features.length && row.features.every((id) => typeof id === 'string'),
    location,
  )
  assert.equal(new Set(row.features).size, row.features.length, location)
}

function checkFields(row: Operation, location: string) {
  for (const key of ['operation', 'entry', 'client', 'method', 'path', 'test', 'kind'] as const) {
    assert(typeof row[key] === 'string' && row[key] === row[key].trim(), location + ' ' + key)
  }
}

function checkMediaLine(row: Operation, location: string) {
  if (row.mediaLine !== undefined)
    assert(
      Number.isSafeInteger(row.mediaLine) &&
        row.mediaLine > 0 &&
        row.kind === 'api' &&
        row.method === 'GET' &&
        row.path === '{grantUrl}',
      location,
    )
}

function checkReason(row: Operation, location: string) {
  if (!row.entry || !row.test || row.kind === 'gap' || row.reason !== undefined) {
    assert(typeof row.reason === 'string' && row.reason.trim(), location + ' reason')
  }
}

function parseRow(value: unknown, location: string): Operation {
  assert(value && typeof value === 'object' && !Array.isArray(value), location)
  const row = value as Operation
  checkFeatures(row, location)
  checkFields(row, location)
  assert(row.operation && ['api', 'local', 'pending', 'server', 'gap'].includes(row.kind), location)
  checkMediaLine(row, location)
  checkReason(row, location)
  return row
}

const uploads = new Set(['shared.upload.sendUploadPart', 'jm.parts.uploadJmParts', 'jm.uploads.uploadParts'])
export const downloadClients = new Set([
  'shared.delivery.createDeliveryDownloads.downloadItem',
  'ic.imageEdit.readEditImage',
  'ic.videoRequests.downloadFromGrant',
  'ic.hypitTransfer.transfer',
  'ic.hypitStudio.resolveReplacement',
  'ic.popost.fetchPlaybackBlob',
  'ic.depthSource.loadOriginal',
  'cy.bookDownload.downloadExport',
  'ic.voiceClone.previewAudio',
  'jm.downloads.downloadSegmentArchive',
  'jm.downloads.downloadFinalComposition',
  'jm.downloads.prepareRoundMediaDownload',
])

function checkGrant({ client, method, path }: Operation, observed: boolean) {
  // 模板首个查询参数可用 ? 表示。签名地址已有查询串，实际直传追加 &。
  const part = /^\{grantUrl\}[?&]partNumber=\{partNumber\}(?:&action=(prepare|confirm))?$/u.exec(path)
  if (part) return assertPartGrant({ client, method, path }, part[1], observed)
  assert(path === '{grantUrl}' && validDirectGrant(client, method, observed), client + ' ' + path)
}

function assertPartGrant(
  row: Pick<Operation, 'client' | 'method' | 'path'>,
  action: string | undefined,
  observed: boolean,
) {
  assert((uploads.has(row.client) || observed) && row.method === (action ? 'POST' : 'PUT'), row.path)
}

function validDirectGrant(client: string, method: string, observed: boolean) {
  if (uploads.has(client)) return method === 'PUT'
  if (downloadClients.has(client)) return method === 'GET'
  return observed && (method === 'GET' || method === 'PUT')
}

function checkWorkbenchFiles(row: Operation, domain: string) {
  for (const file of [row.entry, row.test]) {
    const owner = /\/(ic|cy|jm)-\d{3}(?:[./-]|$)/u.exec(file)?.[1]
    if (owner && owner !== domain && domain !== 'shared') assert(row.reason, file + ' 跨工作台需说明')
  }
}

function checkClientNames(parts: string[], domain: string, catalog: Catalog) {
  const [owner, group, name, member, ...rest] = parts
  assert(owner === domain || owner === 'shared', parts.join('.'))
  assert(group && name && !rest.length && catalog[owner + '.' + group]?.includes(name), parts.join('.'))
  return [group, name, member] as const
}

function checkFactoryMember(name: string, member: string | undefined, client: string, factories: Catalog) {
  const members = factories[name]
  assert(members ? member && members.includes(member) : member === undefined, client)
}

function checkClient(row: Operation, domain: string, catalog: Catalog, factories: Catalog) {
  const parts = row.client.split('.')
  const [group, name, member] = checkClientNames(parts, domain, catalog)
  checkFactoryMember([parts[0], group, name].join('.'), member, row.client, factories)
  if (name === 'createProjectIntent') assert(member === 'submit', row.client)
  if (name === 'createDeliveryDownloads')
    assert(member === 'downloadItem' || member === 'downloadManifest', row.client)
}

function checkMethod(row: Operation) {
  if (row.kind === 'api' || row.method)
    assert(/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/u.test(row.method), row.method)
}

function checkPath(row: Operation, domain: string) {
  const { client, path } = row
  // 授权地址还需交叉检查页面消费点和实测请求。
  if (path.startsWith('{') || uploads.has(client)) return
  if (path) {
    const concrete = path.replace(/\{[\w.-]+\}/gu, 'id')
    assert(
      /^(?:\/api\/|\/admin\/bundles\/api(?:\/|$))/u.test(path) &&
        !/[{}#%\s\\]|\/\.\.?($|\/|\?)|\/\//u.test(concrete) &&
        !path.includes('{grantUrl}'),
      path,
    )
    for (const [, owner] of path.matchAll(/\/workbenches\/(ic|cy|jm)(?=\/|\?|$)/gu)) {
      assert(domain === 'shared' || owner === domain, path)
    }
  }
}

function checkEndpoint(row: Operation, domain: string, catalog: Catalog, factories: Catalog) {
  if (row.kind !== 'api') assert(!row.client && !row.method && !row.path, row.operation)
  checkWorkbenchFiles(row, domain)
  if (row.kind === 'api' || row.client) checkClient(row, domain, catalog, factories)
  checkMethod(row)
  checkPath(row, domain)
}

function checkFeatureOwner(id: string, domain: string, known: Map<string, string[]>) {
  const owner = /^(?:SH|PL)-/u.test(id) ? 'shared' : id.slice(0, 2).toLowerCase()
  const groups = known.get(id)
  assert(groups && owner === domain, domain + ' ' + id)
  return groups
}

function checkFeatureNamespace(row: Operation, id: string, groups: string[]) {
  if (row.kind === 'api')
    assert(groups.includes(row.client.split('.').slice(0, 2).join('.')), id + ' ' + row.client)
}

function checkPending(row: Operation, id: string, domain: string) {
  if (domain === 'jm' && row.kind === 'pending') {
    assert(
      !row.entry && !row.test && /真人|生产|真实|样片/u.test(row.operation + ' ' + row.reason),
      id + ' 真人验证待核',
    )
    return true
  }
  assert.equal(row.kind === 'pending', /^CY-0(?:1[789]|20)$/u.test(id), id)
  return false
}

type CoverageState = { known: Map<string, string[]>; seen: Set<string>; covered: Set<string> }

function recordFeature(row: Operation, id: string, domain: string, state: CoverageState) {
  const groups = checkFeatureOwner(id, domain, state.known)
  checkFeatureNamespace(row, id, groups)
  const manual = checkPending(row, id, domain)
  const key = JSON.stringify([id, row.entry, row.client, row.method, row.path, row.operation])
  assert(!state.seen.has(key), key)
  state.seen.add(key)
  if (!manual) state.covered.add(id)
}

export function inspectCoverage(
  manifests: Record<string, unknown>,
  features: Feature[],
  catalog: Catalog,
  factories: Catalog,
) {
  const operations: Operation[] = []
  const errors: string[] = []
  const known = new Map(features.map((feature) => [feature.id, feature.groups]))
  const seen = new Set<string>()
  const covered = new Set<string>()
  const state = { known, seen, covered }
  for (const [domain, rows] of Object.entries(manifests)) {
    assert(Array.isArray(rows) && rows.length, domain)
    for (const [index, value] of rows.entries()) {
      const location = domain + '[' + index + ']'
      try {
        const row = parseRow(value, location)
        checkFile(row.test, true)
        operations.push(row)
        checkFile(row.entry, false)
        checkEndpoint(row, domain, catalog, factories)
        for (const id of row.features) recordFeature(row, id, domain, state)
      } catch (error) {
        errors.push(location + ' ' + (error instanceof Error ? error.message : String(error)))
      }
    }
  }
  for (const id of known.keys()) if (!covered.has(id)) errors.push(id + ' 缺少操作')
  const gaps = operations.filter(
    (row) => !row.entry || !row.test || row.kind === 'gap' || row.kind === 'pending',
  )
  return { operations, gaps, errors }
}

export function grantErrors(rows: Operation[], observed: ReadonlySet<Operation> = new Set()) {
  const errors: string[] = []
  for (const row of rows) {
    if (!row.path.startsWith('{') && !uploads.has(row.client)) continue
    try {
      checkGrant(row, observed.has(row))
    } catch (error) {
      errors.push(row.client + ' ' + String(error))
    }
  }
  return errors
}

export function validateCoverage(...args: Parameters<typeof inspectCoverage>) {
  const { operations, gaps, errors } = inspectCoverage(...args)
  errors.push(...grantErrors(operations))
  assert(!errors.length, errors.join('\n'))
  return { operations, gaps }
}
