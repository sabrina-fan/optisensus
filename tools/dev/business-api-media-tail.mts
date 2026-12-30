import type { SgNode } from '@ast-grep/napi'
import { nodeName } from './business-api-media-ast.mts'
import { callArgSites } from './business-api-media-calls.mts'
import type { Binding, MediaScan, Site } from './business-api-media-types.mts'

type TailRequest = { path: string; fn: SgNode; value: string; depth: number }
type ResolveCallback = (scan: MediaScan, site: Site, depth: number) => Binding | undefined

export function propertyBinding(scan: MediaScan, request: TailRequest, resolve: ResolveCallback) {
  for (const prop of scan.props.get([request.path, nodeName(request.fn), request.value].join(':')) ?? []) {
    const playback = /^\w+\.\w+\.(\w+PlaybackUrl) \?\? \w+\.\w+\.\w+PlaybackUrl$/u.exec(prop.value)?.[1]
    if (playback) return { field: playback }
    const bound = resolve(scan, prop, request.depth + 1)
    if (bound) return bound
  }
  return undefined
}

export function callArgumentBinding(scan: MediaScan, request: TailRequest, resolve: ResolveCallback) {
  for (const site of callArgSites(scan, nodeName(request.fn), request.value)) {
    const bound = resolve(scan, site, request.depth + 1)
    if (bound) return bound
  }
  return undefined
}
