import type { SgNode } from '@ast-grep/napi'
import { callee, nodeName, nodes, owner } from './business-api-media-ast.mts'
import type { Binding, MediaScan, Site } from './business-api-media-types.mts'

export type Step = { matched: boolean; binding?: Binding }
export const NO_MATCH: Step = { matched: false }

const nullable = /\s*(?:\|\||\?\?)\s*(?:null|undefined|\{\})\s*$/u
const referenceUrl = /^(?:[\w.!?]+\.)?(?:grant|playback|access)!?\.url\b/u
const mediaFieldPattern = /\b([\w]+(?:[pP]layback|preview)Url)\b/u

export function stop(binding?: Binding): Step {
  return binding === undefined ? { matched: true } : { matched: true, binding }
}

function isStatePreview(node: SgNode, value: string) {
  if (value !== 'state.previewUrl') return false
  const fn = owner(node)
  if (!fn) return false
  return nodes(fn, 'variable_declarator').some(
    (item) => nodeName(item) === 'state' && item.field('value')?.text().includes('.state'),
  )
}

type ResolveCallback = (scan: MediaScan, site: Site, depth: number) => Binding | undefined

export function directBinding(scan: MediaScan, site: Site, depth: number, resolve: ResolveCallback): Step {
  const stripped = nullable.test(site.value) ? site.value.replace(nullable, '') : site.value
  if (stripped !== site.value) return stop(resolve(scan, { ...site, value: stripped }, depth + 1))
  if (referenceUrl.test(site.value)) return stop({})
  if (isStatePreview(site.node, site.value)) return stop()
  const field = mediaFieldPattern.exec(site.value)?.[1]
  if (field && !site.value.includes('URL.createObjectURL')) return stop({ field })
  if (site.path.includes('/narration/') && site.value === 'previewUrl') return stop({})
  return NO_MATCH
}

function isGrantState(fn: SgNode) {
  return nodes(fn, 'variable_declarator').some(
    (item) => nodeName(item) === 'grant' && item.field('value')?.field('function')?.text() === 'useState',
  )
}

function grantIssue(scan: MediaScan, path: string, fn: SgNode) {
  const imports = scan.links.get(path)
  for (const call of nodes(fn, 'call_expression')) {
    const issue = callee(call)
    if (!imports?.has(issue)) continue
    if (!/(?:read-grant|read-url|access)/iu.test(issue)) continue
    if (nodes(fn, 'identifier').some((item) => item.text() === issue)) return issue
  }
  return undefined
}

export function grantUrlBinding(scan: MediaScan, path: string, fn: SgNode, value: string) {
  if (value !== 'grant.url' || !isGrantState(fn)) return undefined
  const issue = grantIssue(scan, path, fn)
  return issue ? { issuer: issue } : undefined
}
