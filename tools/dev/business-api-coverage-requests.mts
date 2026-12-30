import assert from 'node:assert/strict'
import { Lang, parse, type SgNode } from '@ast-grep/napi'

// 每个例外只匹配一次。fetch 按第一个参数匹配，别名按所在表达式匹配。
const exceptions: Record<string, [string, ...string[]]> = {
  'lib/ic/media/browser-media.ts': ['fixture', 'url'],
  'lib/ic/director/model-scene.ts': ['local', 'url'],
  'lib/ic/director/model-loader.ts': ['fixture', 'sourceRef'],
  'lib/narration-access.ts': ['session-adapter', 'path'],
  'lib/business-api/host.ts': [
    'session-adapter',
    'original = window.fetch',
    'window.fetch === native',
    'window.fetch = original',
  ],
  'app/admin/roles/access.ts': ['server', 'base + path'],
  'app/change-password/page.tsx': ['server', '`${baseUrl}/api/auth/get-session`'],
  'app/workbench/workbench-read.ts': ['server', 'baseUrl + path'],
  'lib/workbench-access.ts': ['server', '`${baseUrl}${path}`'],
  'lib/ic-director-access.ts': [
    'server',
    "base + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases/' + canvas",
    "base + '/api/auth/get-session'",
  ],
  'lib/canvas-archive-preview.ts': ['server', "endpoint + '?' + query.toString()"],
  'lib/book-page-image-proxy.ts': ['server', "base + '/v1' + url.pathname.slice('/api'.length)"],
  'lib/bundle-media-proxy.ts': ['server', "base + '/v1' + url.pathname.slice('/api'.length)"],
  'lib/canvas-archive-proxy.ts': [
    'server',
    '`${input.baseUrl}${upstreamPathOf(input.segments)}${input.url.search}`',
  ],
  'lib/depth-video-proxy.ts': ['server', '`${input.baseUrl}${input.upstreamPath}`'],
  'lib/editor-delivery-proxy.ts': ['server', '`${baseUrl}${upstreamPathOf(target)}`'],
  'lib/frame-jobs-proxy.ts': [
    'server',
    '`${input.baseUrl}${grantPath}`',
    'uploadUrlOf(grant.url, input.partNumber)',
    '`${baseUrl}${target.path}${search}`',
  ],
  'lib/identity-proxy.ts': ['server', '`${context.baseUrl}${context.path}${context.url.search}`'],
  'lib/library-proxy.ts': ['server', '`${input.baseUrl}${path}${input.url.search}`'],
  'lib/project-history-proxy.ts': ['server', '`${baseUrl}${upstreamPathOf(target)}`'],
  'app/ic-001/canvas/BoardMedia.tsx': ['local', 'src'],
  'app/ic-001/canvas/use-panorama-pixels.ts': ['local', 'inline'],
  'app/ic-003/media-lab/use-waveform.ts': ['local', 'src'],
  'app/ic-003/media-lab/audio-trim-runtime.ts': ['fixture', 'FIXTURES.audio'],
  'app/ic-005/director-lab/director-offline.ts': ['offline-shell', 'shell'],
  'app/ic-013/hypit-lab/export-preview.ts': ['fixture', 'resource'],
  'app/ic-013/hypit-lab/fixture-probe.ts': ['fixture', '`/ic-013/fixtures/${name}.mp4`'],
  'app/ic-013/hypit-lab/use-compile-lab.ts': ['fixture', '`/ic-013/fixtures/project/${name}`'],
  'app/ic-013/hypit-lab/source-policy.ts': ['reference-media', 'input'],
  'app/workbench/use-session-revalidation.ts': ['session-adapter', 'source?.read ?? window.fetch'],
  'app/workbench/[workbench]/WorkbenchAccessGuard.tsx': ['session-adapter', 'window.fetch.bind'],
  'app/workbench/WorkbenchSessionProvider.tsx': [
    'session-adapter',
    "typeof window === 'undefined' ? undefined : window.fetch",
    'base = window.fetch',
    'window.fetch(input, init)',
    'window.fetch === base',
    'window.fetch = wrapped',
    'window.fetch === wrapped',
    'window.fetch = base',
  ],
}

function requestNode(ref: SgNode) {
  let node = ref.parent()
  if (ref.kind() === 'string_fragment') {
    if (node?.parent()?.kind() !== 'subscript_expression') return undefined
    node = node.parent()
  }
  if (node?.kind() === 'member_expression') node = node.parent()
  return !node || node.kind() === 'type_query' ? undefined : node
}

function requestKey(node: SgNode) {
  if (node.field('function')?.text() !== 'fetch') return node.text()
  return node
    .field('arguments')
    ?.children()
    .find((child) => child.isNamed())
    ?.text()
}

function requestReferences(source: string, path: string) {
  const root = parse(path.endsWith('x') ? Lang.Tsx : Lang.TypeScript, source).root()
  return root.findAll({
    rule: {
      any: [
        'identifier',
        'property_identifier',
        'shorthand_property_identifier_pattern',
        'string_fragment',
      ].map((kind) => ({ kind })),
      regex: '^(fetch|XMLHttpRequest|EventSource|WebSocket)$',
    },
  })
}

export function checkRequests(path: string, source: string) {
  const [kind, ...allowed] = exceptions[path.replace(/^apps\/web\//u, '')] ?? []
  const results = []
  for (const ref of requestReferences(source, path)) {
    const node = requestNode(ref)
    if (!node) continue
    const index: number = allowed.indexOf(requestKey(node) ?? '')
    const line = ref.range().start.line + 1
    assert(index >= 0, path + ':' + line + ' 未登记请求 ' + node.text().slice(0, 100))
    allowed.splice(index, 1)
    results.push({ path, line, kind })
  }
  return results
}
