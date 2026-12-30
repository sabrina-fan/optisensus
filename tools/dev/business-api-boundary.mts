import { dirname, join } from 'node:path'
import { type ESTree, parseSync, Visitor } from 'vite'

type Read = (file: string) => string | undefined
type Edge = { target: string; binding?: string }
type NamedNode = { name: string; start: number }

const UPLOAD_LIMITS = 'lib/upload-limits.ts'
const CREDENTIAL =
  /(?:OPTISENSUS_|PLATFORM_|NEXT_PUBLIC_|TC_PLATFORM_)[A-Z_0-9]*(?:SECRET|TOKEN|PASSWORD|KEY|BASE_URL)|-----BEGIN [A-Z ]*PRIVATE KEY-----/u
const SAFE_PROCESS = /^process\.env\.(?:NODE_ENV|NEXT_PUBLIC_(?:COS|PLATFORM)_LOOPBACK_ORIGIN)\b/u
const NARRATION_ENV = /^process\.env\[ENV_NAMES\.narration(?:Prompts|Task)ResponseBytes\]/u

function moduleTarget(source: ESTree.Node | null | undefined): string | null {
  if (source?.type === 'Literal' && typeof source.value === 'string') return source.value
  if (source?.type === 'TemplateLiteral' && !source.expressions.length) {
    return source.quasis[0]?.value.cooked ?? ''
  }
  return null
}

function addModule(edges: Edge[], source: ESTree.Node | null | undefined, binding = '') {
  edges.push({ target: moduleTarget(source) ?? '非静态模块路径', binding })
}

function checkCredential(edges: Edge[], value: string) {
  if (CREDENTIAL.test(value)) edges.push({ target: '服务端凭据' })
}

function uploadLimitsDefault(file: string, node: ESTree.Function, code: string) {
  if (file !== UPLOAD_LIMITS || node.id?.name !== 'resolveWebUploadLimits') return undefined
  const param = node.params[0]
  if (param?.type !== 'AssignmentPattern') return undefined
  return code.slice(param.right.start, param.right.end) === 'process.env' ? param.right.start : undefined
}

function allowedProcess(file: string, code: string, node: NamedNode, limitsDefault: number | undefined) {
  const access = code.slice(node.start)
  if (SAFE_PROCESS.test(access)) return true
  return file === UPLOAD_LIMITS && (node.start === limitsDefault || NARRATION_ENV.test(access))
}

function recordIdentifier(
  file: string,
  code: string,
  node: NamedNode,
  edges: Edge[],
  limitsDefault: number | undefined,
) {
  checkCredential(edges, node.name)
  if (node.name === 'process' && !allowedProcess(file, code, node, limitsDefault)) {
    edges.push({ target: '服务端凭据' })
  }
}

function recordMember(code: string, node: ESTree.MemberExpression, edges: Edge[]) {
  if (node.object.type === 'MetaProperty' && code.slice(node.start, node.end) !== 'import.meta.url') {
    edges.push({ target: 'import.meta' })
  }
}

function recordRequire(node: ESTree.CallExpression, edges: Edge[]) {
  if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
    addModule(edges, node.arguments[0])
  }
}

function recordNew(code: string, node: ESTree.NewExpression, edges: Edge[]) {
  if (node.callee.type !== 'Identifier') return
  const [path, base] = node.arguments
  if (node.callee.name === 'URL' && base && code.slice(base.start, base.end) === 'import.meta.url') {
    addModule(edges, path)
  }
  if (['Worker', 'SharedWorker'].includes(node.callee.name) && path?.type !== 'NewExpression') {
    addModule(edges, path)
  }
}

function importBinding(node: ESTree.ImportDeclaration) {
  return node.specifiers
    .map((s) => (s.type === 'ImportSpecifier' && s.imported.type === 'Identifier' ? s.imported.name : '*'))
    .sort()
    .join(',')
}

function dependencyVisitor(file: string, code: string, edges: Edge[]) {
  let limitsDefault: number | undefined
  return new Visitor({
    FunctionDeclaration(node) {
      limitsDefault = uploadLimitsDefault(file, node, code)
    },
    ExpressionStatement(node) {
      if ('directive' in node && node.directive === 'use server') edges.push({ target: 'use server' })
    },
    TemplateElement(node) {
      checkCredential(edges, node.value.cooked ?? node.value.raw)
    },
    Literal(node) {
      if (typeof node.value === 'string') checkCredential(edges, node.value)
    },
    Identifier: (node) => recordIdentifier(file, code, node, edges, limitsDefault),
    MemberExpression: (node) => recordMember(code, node, edges),
    JSXElement: () => edges.push({ target: 'JSX' }),
    JSXFragment: () => edges.push({ target: 'JSX' }),
    TSExternalModuleReference: (node) => addModule(edges, node.expression),
    CallExpression: (node) => recordRequire(node, edges),
    NewExpression: (node) => recordNew(code, node, edges),
    ImportDeclaration: (node) => addModule(edges, node.source, importBinding(node)),
    ExportAllDeclaration: (node) => addModule(edges, node.source),
    ExportNamedDeclaration(node) {
      if (node.source) addModule(edges, node.source)
    },
    TSImportType: (node) => addModule(edges, node.source, 'typeof'),
    ImportExpression: (node) => addModule(edges, node.source),
  })
}

function dependencies(file: string, code: string) {
  const { program, errors } = parseSync(file, code)
  if (errors.length) throw new Error(file + ': ' + errors[0]?.message)
  const edges: Edge[] = []
  dependencyVisitor(file, code, edges).visit(program)
  return edges
}

function resolve(path: string, read: Read) {
  const paths = [path]
  if (/\.[cm]?jsx?$/u.test(path)) paths.push(path.replace(/j(sx?)$/u, 't$1'))
  if (!/\.\w+$/u.test(path)) {
    for (const suffix of ['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs']) {
      paths.push(path + suffix, path + '/index' + suffix)
    }
  }
  for (const file of paths) {
    const code = read(file)
    if (code !== undefined) return { file, code }
  }
  return undefined
}

const browserPackages = new Set([
  '@noble/hashes/sha2.js',
  '@noble/hashes/utils.js',
  'three',
  'three/addons/loaders/GLTFLoader.js',
  'three/addons/loaders/FBXLoader.js',
  'three/addons/loaders/MTLLoader.js',
  'three/addons/loaders/OBJLoader.js',
])

const DOMAIN_RULES = [
  ['jm', /(?:^|\/)(?:jm|narration)\b/u],
  [
    'ic',
    /(?:^|\/)(?:ic|canvas|camera|director|ue|hypit|popost|remake|depth|script-video|image-creation|image-workflow|image-order|video-generation|video-price|video-order)\b/u,
  ],
  [
    'cy',
    /(?:^|\/)(?:cy|editor|animation|script-pairing|reference-proposal|edit-approval|edit-revision|frame|book|manuscript|sound|library-video|project-history)\b/u,
  ],
] as const

function businessEntry(file: string) {
  return /^lib\/business-api\/(ic|cy|jm|shared)\.ts$/u.exec(file)?.[1]
}

function owner(file: string) {
  for (const [domain, rule] of DOMAIN_RULES) {
    if (rule.test(file)) return domain
  }
  return /^lib\/business-api\/(host|contract)\.ts$/u.exec(file)?.[1]
}

const NO_RULE = Symbol('no rule')

function contractScope(from: string, file: string, binding?: string) {
  if (from !== 'lib/business-api/contract.ts' || binding !== 'typeof') return NO_RULE
  return businessEntry(file) ?? NO_RULE
}

function hostScope(from: string, file: string, binding?: string) {
  if (from !== 'lib/business-api/host.ts' || binding !== 'openNarrationSession') return NO_RULE
  return file === 'lib/narration-api.ts' ? 'jm' : NO_RULE
}

function limitsScope(from: string, file: string, binding?: string) {
  // 深度客户端只读上传默认值。限额模块的 JM 响应预算仍按 JM 边界递归检查。
  if (file === UPLOAD_LIMITS) {
    return from === 'lib/depth-client.ts' && binding === 'WEB_UPLOAD_DEFAULTS' ? NO_RULE : undefined
  }
  if (
    from === UPLOAD_LIMITS &&
    file === 'lib/narration-response-limit.ts' &&
    binding === 'ResponseLimit,expandedLimit'
  )
    return 'jm'
  return NO_RULE
}

function explicitScope(from: string, file: string, binding?: string) {
  const contract = contractScope(from, file, binding)
  if (contract !== NO_RULE) return contract
  const host = hostScope(from, file, binding)
  if (host !== NO_RULE) return host
  return limitsScope(from, file, binding)
}

function sameDomainScope(scope: string, file: string) {
  const domain = owner(file)
  return !domain || domain === scope ? scope : undefined
}

function entryScope(scope: string, file: string) {
  const entry = businessEntry(file)
  if (entry === 'shared') return entry
  if (entry && entry !== scope) return undefined
  return sameDomainScope(scope, file)
}

function scopeFor(scope: string, from: string, file: string, binding?: string) {
  const explicit = explicitScope(from, file, binding)
  return explicit === NO_RULE ? entryScope(scope, file) : explicit
}

const server =
  /(?:^|[./-])(?:proxy|server|credentials?|secrets?)(?:[./-]|$)|\/(?:api-base|workbench-access|project-page-access|ic-director-access|hypit-session|canvas-archive-preview)\.ts$/u

type WalkContext = { issues: Set<string>; visited: Set<string>; read: Read }

function recordIssue(context: WalkContext, parts: string[]) {
  context.issues.add(parts.join(' → '))
}

function allowedScope(parent: string, from: string, file: string, binding?: string) {
  const scope = scopeFor(parent, from, file, binding)
  if (!scope || (server.test(file) && file !== 'lib/proxy-body.ts')) return undefined
  return scope
}

function followEdge(context: WalkContext, trace: string[], scope: string, file: string, edge: Edge) {
  if (browserPackages.has(edge.target)) return
  if (!edge.target.startsWith('.')) {
    recordIssue(context, [...trace, edge.target])
    return
  }
  walk(context, join(dirname(file), edge.target.replace(/[?#].*$/u, '')), trace, scope, edge.binding)
}

function walk(context: WalkContext, path: string, chain: string[], parent: string, binding?: string) {
  const source = path.startsWith('lib/') ? resolve(path, context.read) : undefined
  if (!source) {
    recordIssue(context, [...chain, path])
    return
  }
  const { file, code } = source
  const trace = [...chain, file]
  const scope = allowedScope(parent, chain.at(-1) ?? '', file, binding)
  if (!scope) {
    recordIssue(context, trace)
    return
  }
  const key = scope + ':' + file
  if (context.visited.has(key)) return
  context.visited.add(key)
  for (const edge of dependencies(file, code)) {
    followEdge(context, trace, scope, file, edge)
  }
}

export function violations(domain: string, read: Read): string[] {
  const context: WalkContext = { issues: new Set(), visited: new Set(), read }
  walk(context, 'lib/business-api/' + domain + '.ts', [], domain)
  return [...context.issues]
}
