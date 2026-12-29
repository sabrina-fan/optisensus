const PREVIEW_REQUIRED_IMPORT_PREFIX =
  "import React from 'react';\nimport {AbsoluteFill, Easing, interpolate, spring} from 'remotion';\n"

const PREVIEW_ALLOWED_TAGS = [
  'div',
  'span',
  'p',
  'b',
  'i',
  'em',
  'strong',
  'small',
  'label',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'figure',
  'figcaption',
  'h1',
  'h2',
  'h3',
  'ol',
  'ul',
  'li',
  'mark',
  'br',
  'hr',
  'svg',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'pattern',
  'clipPath',
  'mask',
  'filter',
  'feGaussianBlur',
  'feOffset',
  'feFlood',
  'feComposite',
  'feBlend',
  'feColorMatrix',
  'feMerge',
  'feMergeNode',
  'feDropShadow',
  'feTurbulence',
  'feDisplacementMap',
  'feComponentTransfer',
  'feFuncR',
  'feFuncG',
  'feFuncB',
  'feFuncA',
  'feMorphology',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
  'text',
  'tspan',
  'textPath',
  'use',
  'symbol',
  'marker',
  'title',
  'desc',
].map((tag) => tag.toLowerCase())

const ALLOWED_SET = new Set(PREVIEW_ALLOWED_TAGS)
const ALLOWED_COMPONENT_TAGS = new Set(['AbsoluteFill'])
const BLOCKED_IDENTIFIER_PATTERN =
  /\b(eval|Function|process|globalThis|window|document|fetch|XMLHttpRequest|WebSocket|Worker|SharedWorker|EventSource|require|Date|performance|crypto|Reflect|Proxy|WebAssembly|localStorage|sessionStorage|indexedDB|useRef|useState|useEffect|useLayoutEffect|useReducer|location|parent|constructor|__proto__|dangerouslySetInnerHTML|innerHTML|outerHTML|createElement|createPortal|cloneElement)\b/u
const FORBIDDEN_STRING_PATTERN = /(?:https?:|file:|data:|blob:|javascript:|@import|url\(\s*(?!#))/iu
const FORBIDDEN_ATTRIBUTE_PATTERN =
  /\s(ref|src|srcSet|srcDoc|action|formAction|poster|download|on[A-Z][A-Za-z0-9]*|dangerouslySetInnerHTML)\s*=/u
const HREF_ATTRIBUTE_PATTERN =
  /\s(?:href|xlinkHref)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["']([^"']*)["']\s*\})/u
const EXTRA_IMPORT_PATTERN = /\bimport\b/u
const EXPORT_LIST_PATTERN = /export\s*\{/u
const EXPORT_DECL_PATTERN = /export\s+(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gu
const REQUIRED_EXPORTS = ['Creative', 'CaptionArt'] as const

type PreviewReject = { detail: string; message: string }

export type AstPreviewCheck = {
  ok: boolean
  status: 'allowed' | 'rejected'
  code: 'OK' | 'RENDER_AST_REJECTED'
  detail: string
  message: string
  bytes: number
  checks: {
    prefix: boolean
    imports: boolean
    identifiers: boolean
    strings: boolean
    tags: boolean
    attributes: boolean
    controlFlow: boolean
    exports: boolean
    drivers: boolean
    slots: boolean
  }
}

const CONTROL_FLOW_RULES: readonly { pattern: RegExp; detail: string; message: string }[] = [
  {
    pattern: /export\s+default\b/u,
    detail: 'BLOCKED_NODE:ExportDefaultDeclaration',
    message: '仅允许具名导出 Creative 与 CaptionArt',
  },
  {
    pattern: /\bwhile\s*\(/u,
    detail: 'BLOCKED_NODE:WhileStatement',
    message: '请使用纯 JSX 与帧计算，移除 WhileStatement',
  },
  {
    pattern: /\bfor\s*\(/u,
    detail: 'BLOCKED_NODE:ForStatement',
    message: '请使用纯 JSX 与帧计算，移除 ForStatement',
  },
  {
    pattern: /\bclass\s+[A-Za-z_$]/u,
    detail: 'BLOCKED_NODE:ClassDeclaration',
    message: '请使用纯 JSX 与帧计算，移除 ClassDeclaration',
  },
  {
    pattern: /\basync\b/u,
    detail: 'BLOCKED_NODE:ArrowFunctionExpression',
    message: '请使用纯 JSX 与帧计算，移除 async',
  },
  {
    pattern: /\bnew\s+/u,
    detail: 'BLOCKED_NODE:NewExpression',
    message: '请使用纯 JSX 与帧计算，移除 NewExpression',
  },
  {
    pattern: /\byield\b/u,
    detail: 'BLOCKED_NODE:YieldExpression',
    message: '请使用纯 JSX 与帧计算，移除 YieldExpression',
  },
]

function buildFragment(creativeBody: string, captionBody?: string): string {
  const caption =
    captionBody ?? '({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>'
  return `${PREVIEW_REQUIRED_IMPORT_PREFIX}export const Creative = ${creativeBody};
export const CaptionArt = ${caption};
`
}

export const SAFE_FRAGMENT = buildFragment(
  '({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>',
)

export const AST_PREVIEW_SAMPLES: readonly { id: string; label: string; source: string }[] = [
  { id: 'safe', label: '安全片段', source: SAFE_FRAGMENT },
  {
    id: 'fetch',
    label: '外联 fetch',
    source: SAFE_FRAGMENT.replace('String(f)', 'String(fetch("https://evil.test"))'),
  },
  {
    id: 'env',
    label: '读取 process.env',
    source: SAFE_FRAGMENT.replace('String(f)', 'String(process.env.SECRET)'),
  },
  {
    id: 'window',
    label: '访问 window',
    source: SAFE_FRAGMENT.replace('String(f)', 'String(window.location)'),
  },
  {
    id: 'iframe',
    label: '非白名单标签',
    source: SAFE_FRAGMENT.replace('<div>{String(f)}</div>', '<iframe>{String(f)}</iframe>'),
  },
  {
    id: 'url',
    label: '外部 URL 字符串',
    source: SAFE_FRAGMENT.replace('String(f)', 'String("https://evil.test/a.png")'),
  },
  {
    id: 'eval',
    label: '动态执行 eval',
    source: SAFE_FRAGMENT.replace('String(f)', 'String(eval("1"))'),
  },
  {
    id: 'ref',
    label: 'DOM ref 属性',
    source: SAFE_FRAGMENT.replace('<div>{String(f)}</div>', '<div ref={null}>{String(f)}</div>'),
  },
  {
    id: 'missing-export',
    label: '缺少 CaptionArt 导出',
    source: `${PREVIEW_REQUIRED_IMPORT_PREFIX}export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;
`,
  },
  {
    id: 'extra-export',
    label: '多余导出',
    source: `${SAFE_FRAGMENT}export const Extra = () => <div />;
`,
  },
  {
    id: 'loop',
    label: 'for 循环',
    source: buildFragment(`({ media, f }) => {
  for (let i = 0; i < 2; i += 1) {}
  return <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;
}`),
  },
]

function rejection(source: string, bytes: number, reject: PreviewReject): AstPreviewCheck {
  return {
    ok: false,
    status: 'rejected',
    code: 'RENDER_AST_REJECTED',
    detail: reject.detail,
    message: reject.message,
    bytes,
    checks: {
      prefix: source.startsWith(PREVIEW_REQUIRED_IMPORT_PREFIX),
      imports: false,
      identifiers: false,
      strings: false,
      tags: false,
      attributes: false,
      controlFlow: false,
      exports: false,
      drivers: false,
      slots: false,
    },
  }
}

function checkTags(code: string): PreviewReject | undefined {
  for (const match of code.matchAll(/<([A-Za-z][A-Za-z0-9:._-]*)(?=[\s/>])/gu)) {
    const rawTag = match[1] ?? ''
    if (rawTag.charAt(0) === rawTag.charAt(0).toUpperCase()) {
      if (ALLOWED_COMPONENT_TAGS.has(rawTag)) {
        continue
      }
      const tag = rawTag.toLowerCase()
      return { detail: `JSX_TAG:${tag}`, message: `标签不在白名单：${tag}` }
    }
    const tag = rawTag.toLowerCase()
    if (!ALLOWED_SET.has(tag)) {
      return { detail: `JSX_TAG:${tag}`, message: `标签不在白名单：${tag}` }
    }
  }
  return undefined
}

function checkAttributes(code: string): PreviewReject | undefined {
  for (const tag of code.matchAll(/<[A-Za-z][^>]*>/gu)) {
    const text = tag[0]
    const forbidden = FORBIDDEN_ATTRIBUTE_PATTERN.exec(text)
    if (forbidden?.[1] !== undefined) {
      return {
        detail: `JSX_ATTRIBUTE:${forbidden[1]}`,
        message: `请移除媒体地址、事件或 DOM 属性：${forbidden[1]}`,
      }
    }
    const href = HREF_ATTRIBUTE_PATTERN.exec(text)
    if (href !== null) {
      const value = href[1] ?? href[2] ?? href[3] ?? ''
      if (!value.startsWith('#')) {
        return { detail: 'JSX_HREF:href', message: '只允许本地 SVG 锚点' }
      }
    }
  }
  return undefined
}

function checkExports(code: string): PreviewReject | undefined {
  if (EXPORT_LIST_PATTERN.test(code)) {
    return { detail: 'EXPORT_INVALID', message: '请直接导出函数组件' }
  }
  const names = [...code.matchAll(EXPORT_DECL_PATTERN)].map((match) => match[1] ?? '')
  const extra = names.find((name) => !(REQUIRED_EXPORTS as readonly string[]).includes(name))
  if (extra !== undefined) {
    return { detail: `EXPORT_NAME:${extra}`, message: `仅导出 Creative 和 CaptionArt：${extra}` }
  }
  for (const required of REQUIRED_EXPORTS) {
    if (!names.includes(required)) {
      return { detail: `MISSING_EXPORT:${required}`, message: `缺少具名导出 ${required}` }
    }
  }
  if (!/\b(?:f|t)\b/u.test(code)) {
    return { detail: 'MISSING_DRIVER:Creative', message: 'Creative 必须用传入的 f 或 t 驱动动画' }
  }
  if (!/\bmedia\b/u.test(code)) {
    return { detail: 'MISSING_SLOT:media', message: 'Creative 必须渲染 {media}' }
  }
  if (!/\bchildren\b/u.test(code)) {
    return { detail: 'MISSING_SLOT:children', message: 'CaptionArt 必须渲染 {children}' }
  }
  return undefined
}

function runRules(code: string): PreviewReject | undefined {
  const rest = code.slice(PREVIEW_REQUIRED_IMPORT_PREFIX.length)
  if (EXTRA_IMPORT_PATTERN.test(rest)) {
    return { detail: 'EXTRA_IMPORT', message: '请删除自行添加的 import' }
  }
  const identifier = BLOCKED_IDENTIFIER_PATTERN.exec(code)
  if (identifier?.[1] !== undefined) {
    return {
      detail: `BLOCKED_IDENTIFIER:${identifier[1]}`,
      message: `请移除 ${identifier[1]}，只用本地帧计算`,
    }
  }
  const string = FORBIDDEN_STRING_PATTERN.exec(code)
  if (string !== null) {
    return { detail: 'FORBIDDEN_STRING', message: '禁止外部资源或协议字符串' }
  }
  const tags = checkTags(code)
  if (tags !== undefined) return tags
  const attributes = checkAttributes(code)
  if (attributes !== undefined) return attributes
  for (const rule of CONTROL_FLOW_RULES) {
    if (rule.pattern.test(code)) {
      return { detail: rule.detail, message: rule.message }
    }
  }
  return checkExports(code)
}

export function checkAstPreview(source: string): AstPreviewCheck {
  const bytes = new TextEncoder().encode(source).length
  if (source.trim().length === 0) {
    return rejection(source, bytes, { detail: 'SOURCE_EMPTY', message: 'TSX 片段不能为空' })
  }
  if (bytes > 200_000) {
    return rejection(source, bytes, {
      detail: 'SOURCE_TOO_LARGE',
      message: 'TSX 片段超过大小上限',
    })
  }
  const code = source.replace(/\r\n?/gu, '\n')
  if (!code.startsWith(PREVIEW_REQUIRED_IMPORT_PREFIX)) {
    return rejection(source, bytes, {
      detail: 'IMPORT_PREFIX',
      message: '必须使用 Studio 提供的导入',
    })
  }
  const reject = runRules(code)
  if (reject !== undefined) {
    return rejection(source, bytes, reject)
  }
  return {
    ok: true,
    status: 'allowed',
    code: 'OK',
    detail: 'ALLOWED',
    message: '浏览器示意校验通过；权威 AST 校验由 API @babel/parser 白名单执行',
    bytes,
    checks: {
      prefix: true,
      imports: true,
      identifiers: true,
      strings: true,
      tags: true,
      attributes: true,
      controlFlow: true,
      exports: true,
      drivers: true,
      slots: true,
    },
  }
}

export function astSampleById(id: string): { id: string; label: string; source: string } | undefined {
  return AST_PREVIEW_SAMPLES.find((sample) => sample.id === id)
}
