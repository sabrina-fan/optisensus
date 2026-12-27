import { Lang, parse, type SgNode } from '@ast-grep/napi'

// 匹配已登记的推理服务域名，URL 中的凭据与参数不进入报告。
const provider =
  /^(?:https?|wss?):\/\/(?:[^/@\s]+@)?(?:[\w-]+\.)*(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|ark\.[\w-]+\.volces\.com|openspeech\.bytedance\.com|api\.openai\.com|api\.anthropic\.com)(?=[:/?#\x60'"]|$)/i
const entry = /\/(?:web|api|contracts)(?:\/index)?\.[cm]?[jt]sx?$/
const internals = /(?:^|\/)(domain|application|infrastructure|presentation|workers|internal)(?:\/|\.|$)/

export type PaidGatewayEntrypoint = {
  readonly file: string
  readonly status: 'covered' | 'indirect' | 'non-billed'
  readonly entrypoints: readonly string[]
  readonly note: string
}

// 付费模型/语音平台客户端的静态清单。所有真实付费入口必须经 PlatformGatewayService
// 或 BudgetedCallService 预留与结算；不再保留 legacy 绕过。模型能力查询属于只读非计费调用，
// 单独登记在 NON_BILLED_GATEWAY_ENTRYPOINTS。
export const PAID_GATEWAY_ENTRYPOINTS: readonly PaidGatewayEntrypoint[] = [
  {
    file: 'apps/api/src/platform-gateway.service.ts',
    status: 'covered',
    entrypoints: [
      'forModel.submitInvocation',
      'forSpeech.submitTranscription',
      'forSpeech.submitAnalysis',
      'forSpeech.submitSynthesis',
    ],
    note: '唯一持有原始平台客户端的适配层；付费提交经 BudgetedCallService 预留、结算与对账。',
  },
  {
    file: 'apps/api/src/model-gateway.service.ts',
    status: 'covered',
    entrypoints: [
      'submitInvocation',
      'prepareInvocationStream',
      'ocrProjectSample',
      'depthProjectSample',
      'generateProjectArtifacts',
    ],
    note: '公开模型网关全部付费入口经 BudgetedCallService 预留与结算。',
  },
  {
    file: 'apps/api/src/speech-gateway.service.ts',
    status: 'covered',
    entrypoints: ['submitTranscription', 'submitAnalysis', 'submitSynthesis'],
    note: '公开语音网关全部付费入口经 BudgetedCallService 预留与结算。',
  },
  {
    file: 'apps/api/src/image-workflow.service.ts',
    status: 'indirect',
    entrypoints: ['generateProjectArtifacts'],
    note: '经 ModelGatewayService 公开入口调用，已具备统一预算包装。',
  },
  {
    file: 'apps/api/src/script-video/model.service.ts',
    status: 'indirect',
    entrypoints: ['submitInvocation', 'generateProjectArtifacts'],
    note: '经 ModelGatewayService 公开入口调用，已具备统一预算包装。',
  },
  {
    file: 'apps/api/src/agent-evaluation/http.service.ts',
    status: 'covered',
    entrypoints: ['executeEvaluationCase'],
    note: '评测模型调用经 PlatformGatewayService.forModel 预留与结算。',
  },
  {
    file: 'apps/api/src/book-studio-platform.service.ts',
    status: 'covered',
    entrypoints: ['transcribe', 'generateFreeText', 'generateIdeasText'],
    note: '书稿转写与文本生成经 PlatformGatewayService.forSpeech/forModel 预留与结算；能力查询只读。',
  },
  {
    file: 'apps/api/src/canvas-assistant-gateway.ts',
    status: 'covered',
    entrypoints: ['invokeModel'],
    note: '画布助手模型调用经 PlatformGatewayService.forModel 预留与结算。',
  },
  {
    file: 'apps/api/src/canvas-assistant/media-action.ts',
    status: 'covered',
    entrypoints: ['transcribe'],
    note: '助手音视频转写按本人项目调用 PlatformGatewayService.forSpeech 预留与结算。',
  },
  {
    file: 'apps/api/src/depth-client.ts',
    status: 'covered',
    entrypoints: ['depthGateway'],
    note: '深度任务客户端工厂改由 PlatformGatewayService.forModel 提供统一预算包装。',
  },
  {
    file: 'apps/api/src/edit-revision-model.service.ts',
    status: 'covered',
    entrypoints: ['generatePatch'],
    note: '剪辑补丁模型调用经 PlatformGatewayService.forModel 预留与结算；能力查询只读。',
  },
  {
    file: 'apps/api/src/editor-pause-platform.service.ts',
    status: 'covered',
    entrypoints: ['analyzeSource'],
    note: '停顿分析语音调用经 PlatformGatewayService.forSpeech 预留与结算。',
  },
  {
    file: 'apps/api/src/jm-access.ts',
    status: 'covered',
    entrypoints: ['buildDeps'],
    note: 'JM 语音经 PlatformGatewayService.forSpeech 预留与结算；JM 生成绑定统一 JM 预留账本后提交平台。',
  },
  {
    file: 'apps/api/src/popost/speech.service.ts',
    status: 'covered',
    entrypoints: ['synthesize'],
    note: '后期配音合成经 PlatformGatewayService.forSpeech 预留与结算；能力查询只读。',
  },
  {
    file: 'apps/api/src/reference-model.service.ts',
    status: 'covered',
    entrypoints: ['propose'],
    note: '参考分析风格提案经 PlatformGatewayService.forModel 预留与结算。',
  },
  {
    file: 'apps/api/src/remake-plan/platform.service.ts',
    status: 'covered',
    entrypoints: ['submitSpeechAnalysis', 'runOcrOnFrame'],
    note: '翻拍计划语音分析与 OCR 经 PlatformGatewayService.forSpeech/forModel 预留与结算。',
  },
  {
    file: 'apps/api/src/script-pairing-platform.service.ts',
    status: 'covered',
    entrypoints: ['submitTranscription'],
    note: '脚本配对转写经 PlatformGatewayService.forSpeech 预留与结算。',
  },
  {
    file: 'apps/api/src/hypit-remake/gateway.ts',
    status: 'covered',
    entrypoints: ['generate', 'transcribe'],
    note: 'Hypit 视觉分析与语音转写经 PlatformGatewayService.forModel/forSpeech 预留与结算。',
  },
]

export const NON_BILLED_GATEWAY_ENTRYPOINTS: readonly PaidGatewayEntrypoint[] = [
  {
    file: 'apps/api/src/model-selection.service.ts',
    status: 'non-billed',
    entrypoints: ['listCapabilities'],
    note: '只读模型能力查询，经 PlatformGatewayService.listCapabilities；不预留、不结算、不产生供应商调用。',
  },
  {
    file: 'apps/api/src/canvas-assistant/generation-config.ts',
    status: 'non-billed',
    entrypoints: ['generationConfig'],
    note: '只读本人已授权的模型档案，不能通过查询入口创建生成订单。',
  },
]

const gatewayClientWhitelist = new Set([
  'apps/api/src/platform-gateway.service.ts',
  'apps/api/src/model-gateway.service.ts',
  'apps/api/src/speech-gateway.service.ts',
])
const jmLedgerFile = 'apps/api/src/jm-access.ts'
const rawClientModule = /(?:^|\/)(?:model-gateway|speech-gateway)\.client(?:\.js|\.ts)?$/u

function typeOnlyImport(statement: SgNode): boolean {
  if (statement.children().some((child) => child.kind() === 'type')) return true
  const clause = statement.children().find((child) => child.kind() === 'import_clause')
  if (clause?.children().some((child) => child.kind() === 'identifier')) return false
  const kind = clause ? 'import_specifier' : 'export_specifier'
  const specifiers = statement.findAll({ rule: { kind } })
  return (
    specifiers.length > 0 &&
    specifiers.every((item) => item.children().some((child) => child.kind() === 'type'))
  )
}

function runtimeImport(node: SgNode): boolean {
  const operation = node.field('function')?.text()
  if (operation !== 'import' && operation !== 'require') return false
  const argument = node
    .field('arguments')
    ?.children()
    .find((child) => child.isNamed() && child.kind() !== 'comment')
  if (!argument || !rawClientModule.test(argument.text().slice(1, -1))) return false
  return !node
    .ancestors()
    .some((parent) =>
      ['type_alias_declaration', 'type_annotation', 'type_query', 'interface_declaration'].includes(
        String(parent.kind()),
      ),
    )
}

function accessesExternalLedger(node: SgNode): boolean {
  const name = 'externalLedgerModelApi'
  switch (node.kind()) {
    case 'member_expression':
      return node.field('property')?.text() === name
    case 'subscript_expression':
      return node.field('index')?.text().slice(1, -1) === name
    case 'pair_pattern':
      return node.field('key')?.text().replace(/['"]/gu, '') === name
    case 'shorthand_property_identifier_pattern':
      return node.text() === name
    default:
      return false
  }
}

function rawClientReference(node: SgNode): boolean {
  switch (node.kind()) {
    case 'import_statement':
    case 'export_statement':
      return rawClientModule.test(node.field('source')?.text().slice(1, -1) ?? '') && !typeOnlyImport(node)
    case 'new_expression':
      return /^(?:[\w$]+\.)?(?:ModelGatewayClient|SpeechGatewayClient)$/u.test(
        node.field('constructor')?.text() ?? '',
      )
    case 'call_expression':
      return runtimeImport(node)
    default:
      return false
  }
}

type PatternIssue = {
  from: string
  line: number
  rule: { name: string; severity: 'error' }
}

function providerIssues(file: string, root: SgNode): PatternIssue[] {
  const issues: PatternIssue[] = []
  for (const node of root.findAll({ rule: { any: [{ kind: 'string' }, { kind: 'template_string' }] } })) {
    if (!provider.test(node.text().slice(1))) continue
    issues.push({
      from: file,
      line: node.range().start.line + 1,
      rule: { name: 'model-endpoint', severity: 'error' },
    })
  }
  return issues
}

const gatewayReferences = [
  'new_expression',
  'import_statement',
  'export_statement',
  'call_expression',
  'member_expression',
  'subscript_expression',
  'pair_pattern',
  'shorthand_property_identifier_pattern',
].map((kind) => ({ kind }))

function gatewayIssues(file: string, root: SgNode): PatternIssue[] {
  const issues: PatternIssue[] = []
  if (!file.startsWith('apps/api/src/') || gatewayClientWhitelist.has(file)) return issues
  for (const node of root.findAll({ rule: { any: gatewayReferences } })) {
    if (!rawClientReference(node) && !(file !== jmLedgerFile && accessesExternalLedger(node))) continue
    issues.push({
      from: file,
      line: node.range().start.line + 1,
      rule: { name: 'paid-gateway-bypass', severity: 'error' },
    })
  }
  return issues
}

function reexportIssues(file: string, root: SgNode): PatternIssue[] {
  const issues: PatternIssue[] = []
  if (!entry.test(file)) return issues
  for (const node of root.findAll({ rule: { kind: 'export_statement' } })) {
    const source = node.field('source')?.text().slice(1, -1)
    if (!source || !internals.test(source)) continue
    issues.push({
      from: file,
      line: node.range().start.line + 1,
      rule: { name: 'private-reexport', severity: 'error' },
    })
  }
  return issues
}

export function patternViolations(file: string, code: string) {
  if (!/(^|\/)(?:apps|modules|packages|platform|engines|devices)\//.test(file)) return []
  const root = parse(file.endsWith('x') ? Lang.Tsx : Lang.TypeScript, code).root()
  return [...providerIssues(file, root), ...gatewayIssues(file, root), ...reexportIssues(file, root)]
}
