export const REQUIRED_IMPORT_PREFIX =
  "import React from 'react';\nimport {AbsoluteFill, Easing, interpolate, spring} from 'remotion';\n"

export const AST_LIMITS = {
  maxNodes: 40_000,
  maxDepth: 140,
  maxBytes: 200_000,
} as const

export const REQUIRED_EXPORTS = ['Creative', 'CaptionArt'] as const
export type RequiredExport = (typeof REQUIRED_EXPORTS)[number]

export const EXPORT_SLOTS: Readonly<Record<RequiredExport, 'media' | 'children'>> = {
  Creative: 'media',
  CaptionArt: 'children',
}

export const DRIVE_IDS = ['f', 't', 'media', 'children'] as const

export const BLOCKED_IDENTIFIERS: ReadonlySet<string> = new Set(
  (
    'eval Function constructor prototype __proto__ require process global globalThis self window document opener ' +
    'navigator localStorage sessionStorage indexedDB caches fetch XMLHttpRequest WebSocket Worker SharedWorker ' +
    'EventSource BroadcastChannel postMessage importScripts sendBeacon setTimeout setInterval requestAnimationFrame ' +
    'queueMicrotask cancelAnimationFrame Date performance crypto random Reflect Proxy WebAssembly Audio Image ' +
    'createElement createPortal cloneElement dangerouslySetInnerHTML innerHTML outerHTML insertAdjacentHTML ' +
    'ownerDocument defaultView getContext getComputedStyle useEffect useLayoutEffect useRef useState useReducer'
  ).split(' '),
)

export const CONTEXTUAL_BLOCKED_IDENTIFIERS: ReadonlySet<string> = new Set(['parent', 'location'])

export const ALLOWED_TAGS: ReadonlySet<string> = new Set(
  (
    'div span p b i em strong small label section article main header footer aside figure figcaption h1 h2 h3 ' +
    'ol ul li mark br hr svg defs linearGradient radialGradient stop pattern clipPath mask filter ' +
    'feGaussianBlur feOffset feFlood feComposite feBlend feColorMatrix feMerge feMergeNode feDropShadow ' +
    'feTurbulence feDisplacementMap feComponentTransfer feFuncR feFuncG feFuncB feFuncA feMorphology g path ' +
    'circle ellipse rect polygon polyline line text tspan textPath use symbol marker title desc'
  )
    .split(' ')
    .map((tag) => tag.toLowerCase()),
)

export const DISALLOWED_NODE_TYPES: ReadonlySet<string> = new Set(
  (
    'Import ImportExpression MetaProperty NewExpression ThisExpression WithStatement DebuggerStatement ' +
    'WhileStatement ForStatement DoWhileStatement ForOfStatement ForInStatement ClassExpression ' +
    'ClassDeclaration AwaitExpression YieldExpression TaggedTemplateExpression ExportAllDeclaration ' +
    'ExportDefaultDeclaration TSImportEqualsDeclaration TSExportAssignment'
  ).split(' '),
)

export const SKIPPED_KEYS: ReadonlySet<string> = new Set([
  'loc',
  'start',
  'end',
  'extra',
  'comments',
  'leadingComments',
  'trailingComments',
  'innerComments',
  'typeAnnotation',
  'typeParameters',
  'returnType',
])

export const FORBIDDEN_STRING_PATTERN = /(?:https?:|file:|data:|blob:|javascript:|@import|url\(\s*(?!#))/iu
export const FORBIDDEN_ATTRIBUTE_PATTERN =
  /^(?:ref|src|srcSet|srcDoc|action|formAction|poster|download|on[A-Z]|dangerously)/iu
export const ANCHOR_ATTRIBUTE_PATTERN = /^(?:xlinkHref|href)$/iu
