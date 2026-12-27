import { maxContextNodes } from './catalog.js'
import { assistantFail } from './errors.js'

type RecordValue = Record<string, unknown>

type PositionArg = { x: number; y: number }
export type CreateTextArgs = {
  nodeId?: string
  title: string
  content: string
  position?: PositionArg
  sourceNodeIds: string[]
  width?: number
  height?: number
}
export type UpdateTextArgs = { nodeId: string; title?: string; content?: string }
export type UpdateNodeArgs = {
  nodeId: string
  title?: string
  position?: PositionArg
  width?: number
  height?: number
}
export type DeleteNodeArgs = { nodeId: string }
export type CreateConnectionArgs = {
  fromNodeId: string
  toNodeId: string
  fromPortId?: string
  toPortId?: string
}
export type DeleteConnectionArgs = { connectionId: string }
export type ArrangeNodesArgs = { nodeIds?: string[]; columns?: number }

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u

function fail(message: string): never {
  return assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', message)
}

function recordOf(value: unknown): RecordValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail('工具参数必须是对象')
  return value as RecordValue
}

function onlyKeys(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): RecordValue {
  const record = recordOf(value)
  const allowed = new Set([...required, ...optional])
  if (Object.keys(record).some((key) => !allowed.has(key))) fail('工具参数包含未声明字段')
  if (!required.every((key) => Object.hasOwn(record, key))) fail('工具参数缺少必填字段')
  return record
}

function identifierArg(value: unknown, label: string): string {
  if (typeof value !== 'string' || !identifierPattern.test(value)) fail(`${label}不合法`)
  return value
}

function boundedString(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) fail(`${label}长度不合法`)
  if (min > 0 && value.trim().length === 0) fail(`${label}不能为空`)
  return value
}

function boundedNumber(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(`${label}超出允许范围`)
  }
  return value
}

function positionArg(value: unknown): PositionArg {
  const record = onlyKeys(value, ['x', 'y'])
  return {
    x: boundedNumber(record.x, '横坐标', -1_000_000, 1_000_000),
    y: boundedNumber(record.y, '纵坐标', -1_000_000, 1_000_000),
  }
}

function optionalTitle(record: RecordValue): string | undefined {
  return Object.hasOwn(record, 'title') ? boundedString(record.title, '标题', 1, 200) : undefined
}

function optionalContent(record: RecordValue): string | undefined {
  return Object.hasOwn(record, 'content') ? boundedString(record.content, '正文', 0, 8000) : undefined
}

function optionalSize(record: RecordValue, key: 'width' | 'height'): number | undefined {
  if (!Object.hasOwn(record, key)) return undefined
  return boundedNumber(record[key], key === 'width' ? '宽度' : '高度', 1, 4000)
}

function optionalPosition(record: RecordValue): PositionArg | undefined {
  return Object.hasOwn(record, 'position') ? positionArg(record.position) : undefined
}

export function parseCreateTextArgs(value: unknown): CreateTextArgs {
  const record = onlyKeys(
    value,
    ['title', 'content'],
    ['width', 'height', 'nodeId', 'position', 'sourceNodeIds'],
  )
  const position = optionalPosition(record)
  const nodeId = optionalIdentifier(record, 'nodeId', '临时节点 ID')
  const width = optionalSize(record, 'width')
  const height = optionalSize(record, 'height')
  return {
    ...(nodeId === undefined ? {} : { nodeId }),
    title: boundedString(record.title, '标题', 1, 200),
    content: boundedString(record.content, '正文', 0, 8000),
    ...(position ? { position } : {}),
    sourceNodeIds: textSources(record.sourceNodeIds),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  }
}

export function parseUpdateTextArgs(value: unknown): UpdateTextArgs {
  const record = onlyKeys(value, ['nodeId'], ['title', 'content'])
  const title = optionalTitle(record)
  const content = optionalContent(record)
  if (title === undefined && content === undefined) fail('至少需要更新标题或正文')
  return {
    nodeId: identifierArg(record.nodeId, '节点 ID'),
    ...(title === undefined ? {} : { title }),
    ...(content === undefined ? {} : { content }),
  }
}

export function parseUpdateNodeArgs(value: unknown): UpdateNodeArgs {
  const record = onlyKeys(value, ['nodeId'], ['title', 'position', 'width', 'height'])
  const title = optionalTitle(record)
  const position = optionalPosition(record)
  const width = optionalSize(record, 'width')
  const height = optionalSize(record, 'height')
  if (title === undefined && position === undefined && width === undefined && height === undefined) {
    fail('至少需要更新一个节点属性')
  }
  return {
    nodeId: identifierArg(record.nodeId, '节点 ID'),
    ...(title === undefined ? {} : { title }),
    ...(position === undefined ? {} : { position }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  }
}

export function parseDeleteNodeArgs(value: unknown): DeleteNodeArgs {
  const record = onlyKeys(value, ['nodeId'])
  return { nodeId: identifierArg(record.nodeId, '节点 ID') }
}

function optionalIdentifier(record: RecordValue, key: string, label: string): string | undefined {
  return Object.hasOwn(record, key) ? identifierArg(record[key], label) : undefined
}

export function parseCreateConnectionArgs(value: unknown): CreateConnectionArgs {
  const record = onlyKeys(value, ['fromNodeId', 'toNodeId'], ['fromPortId', 'toPortId'])
  const fromPortId = optionalIdentifier(record, 'fromPortId', '起点端口')
  const toPortId = optionalIdentifier(record, 'toPortId', '终点端口')
  return {
    fromNodeId: identifierArg(record.fromNodeId, '起点节点'),
    toNodeId: identifierArg(record.toNodeId, '终点节点'),
    ...(fromPortId === undefined ? {} : { fromPortId }),
    ...(toPortId === undefined ? {} : { toPortId }),
  }
}

export function parseDeleteConnectionArgs(value: unknown): DeleteConnectionArgs {
  const record = onlyKeys(value, ['connectionId'])
  return { connectionId: identifierArg(record.connectionId, '连线 ID') }
}

function nodeIdList(value: unknown, max = 100): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) fail('节点列表不合法')
  const ids = value.map((item) => identifierArg(item, '节点 ID'))
  if (new Set(ids).size !== ids.length) fail('节点列表包含重复 ID')
  return ids
}

export function parseArrangeNodesArgs(value: unknown): ArrangeNodesArgs {
  const record = onlyKeys(value, [], ['nodeIds', 'columns'])
  const nodeIds = Object.hasOwn(record, 'nodeIds') ? nodeIdList(record.nodeIds) : undefined
  let columns: number | undefined
  if (Object.hasOwn(record, 'columns')) {
    if (
      typeof record.columns !== 'number' ||
      !Number.isSafeInteger(record.columns) ||
      record.columns < 1 ||
      record.columns > 10
    ) {
      fail('列数必须是 1 到 10 的整数')
    }
    columns = record.columns
  }
  return {
    ...(nodeIds === undefined ? {} : { nodeIds }),
    ...(columns === undefined ? {} : { columns }),
  }
}

function queryPage(record: RecordValue) {
  if (!Object.hasOwn(record, 'page') && !Object.hasOwn(record, 'pageSize')) return undefined
  const { page: rawPage = 1, pageSize: rawSize = 20 } = record
  const page = boundedNumber(rawPage, '页码', 1, Number.MAX_SAFE_INTEGER)
  const pageSize = boundedNumber(rawSize, '每页数量', 1, 50)
  if (!Number.isInteger(page) || !Number.isInteger(pageSize)) fail('页码与每页数量必须是整数')
  return { page, pageSize }
}

export function parseQueryNodesArgs(value: unknown) {
  const record = onlyKeys(value, [], ['nodeId', 'type', 'keyword', 'page', 'pageSize'])
  const allowedTypes = ['text', 'image', 'audio', 'video', 'config', 'group', 'panorama', 'director']
  if (
    Object.hasOwn(record, 'type') &&
    (typeof record.type !== 'string' || !allowedTypes.includes(record.type))
  ) {
    fail('节点类型不合法')
  }
  if (Object.hasOwn(record, 'keyword')) boundedString(record.keyword, '关键字', 1, 200)
  return {
    pagination: queryPage(record),
    ...(Object.hasOwn(record, 'nodeId') ? { nodeId: identifierArg(record.nodeId, '节点 ID') } : {}),
    ...(Object.hasOwn(record, 'type') ? { type: record.type as string } : {}),
    ...(Object.hasOwn(record, 'keyword') ? { keyword: record.keyword as string } : {}),
  }
}

export function parseGroupArgs(value: unknown) {
  const record = onlyKeys(value, ['nodeIds'], ['title'])
  const nodeIds = nodeIdList(record.nodeIds, maxContextNodes)
  if (nodeIds.length < 2) fail('分组至少需要两个节点')
  return { nodeIds, title: optionalTitle(record) ?? '组' }
}

function textSources(raw: unknown) {
  return raw === undefined || (Array.isArray(raw) && !raw.length) ? [] : nodeIdList(raw, maxContextNodes)
}

export function parsePrimaryScriptArgs(value: unknown) {
  const record = onlyKeys(value, ['title', 'content', 'projectTitle'], ['sourceNodeIds'])
  const sourceNodeIds = textSources(record.sourceNodeIds)
  return {
    title: boundedString(record.title, '标题', 1, 200),
    content: boundedString(record.content, '剧本正文', 1, 20000),
    projectTitle: boundedString(record.projectTitle, '项目名称建议', 1, 200),
    sourceNodeIds,
  }
}
