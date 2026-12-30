import type { SgNode } from '@ast-grep/napi'
import { resolveBindings } from './business-api-media-resolve.mts'
import { scanMedia } from './business-api-media-scan.mts'
import type { Media } from './business-api-media-types.mts'

export { responseFields } from './business-api-media-response.mts'
export type { Media } from './business-api-media-types.mts'

export function nativeReads(files: Map<string, string | SgNode>) {
  const scan = scanMedia(files)
  const media: Media[] = []
  const seen = new Set<string>()
  for (const site of scan.sinks) {
    const expression = site.node.text()
    const bindings = resolveBindings(scan, site)
    for (const binding of bindings) {
      const line = site.node.range().start.line + 1
      const key = [site.path, line, binding.issuer ?? '', binding.field ?? '', binding.endpoint ?? ''].join(
        '|',
      )
      if (seen.has(key)) continue
      seen.add(key)
      media.push({
        path: site.path,
        line,
        kind: /^(?:\w+\.)?href/u.test(expression) ? 'link' : 'embed',
        expression,
        ...binding,
      })
    }
  }
  return media
}
