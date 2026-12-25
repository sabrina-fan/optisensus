import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { assistantFailure, assistantScopeFromGrant, hashAssistantToken } from './canvas-assistant-http.js'
import { CanvasAssistantDatabaseService } from './canvas-assistant-database.service.js'
import {
  AssistantError,
  changeSummary,
  createToolContext,
  grantedToolDefinitions,
  isAssistantToolName,
  mcpToolView,
  planToolCalls,
  type AssistantGrantRecord,
  type AssistantScope,
  type AssistantToolCall,
} from './canvas-assistant/index.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasError } from './canvas/index.js'
import { currentTraceId } from './observability-context.js'

type JsonRpcId = string | number

type ParsedRpc = {
  readonly id?: JsonRpcId
  readonly method: string
  readonly params?: Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const rpcKeys = new Set(['jsonrpc', 'id', 'method', 'params'])

function validRpcId(value: unknown): boolean {
  if (value === undefined) return true
  return typeof value === 'string' || typeof value === 'number'
}

function validRpcMethod(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128
}

function validRpcParams(value: unknown): boolean {
  return value === undefined || isRecord(value)
}

function parseRpc(body: unknown): ParsedRpc | undefined {
  if (!isRecord(body)) return undefined
  if (Object.keys(body).some((key) => !rpcKeys.has(key))) return undefined
  if (body.jsonrpc !== '2.0' || !validRpcMethod(body.method)) return undefined
  if (!validRpcId(body.id) || !validRpcParams(body.params)) return undefined
  const id = body.id === undefined ? {} : { id: body.id as JsonRpcId }
  const params = body.params === undefined ? {} : { params: body.params as Record<string, unknown> }
  return { ...id, method: body.method, ...params }
}

type ToolCallParams = { name: string; arguments: Record<string, unknown> }

function parseToolCallParams(params: Record<string, unknown> | undefined): ToolCallParams | undefined {
  if (!params) return undefined
  if (Object.keys(params).some((key) => key !== 'name' && key !== 'arguments')) return undefined
  const name = params.name
  const rawArgs = params.arguments === undefined ? {} : params.arguments
  if (typeof name !== 'string' || name.length < 1 || name.length > 128) return undefined
  if (!isRecord(rawArgs)) return undefined
  return { name, arguments: rawArgs }
}

function toolAuthorized(grant: AssistantGrantRecord, name: string): boolean {
  return isAssistantToolName(name) && grant.allowedTools.includes(name)
}

function rpcResult(id: JsonRpcId | null, result: unknown) {
  return { jsonrpc: '2.0', id, result }
}

function rpcError(id: JsonRpcId | null, code: number, message: string, data?: Record<string, unknown>) {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  }
}

function toolError(code: string, message: string) {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
    structuredContent: { code, message },
  }
}

function toolContent(structuredContent: Record<string, unknown>) {
  return {
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
  }
}

function bearerToken(header: string | undefined): string | undefined {
  if (header === undefined) return undefined
  const match = /^Bearer\s+(\S+)$/iu.exec(header.trim())
  return match?.[1]
}

@Injectable()
export class McpCanvasService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(CanvasAssistantDatabaseService) private readonly assistants: CanvasAssistantDatabaseService,
    @Inject(CanvasDatabaseService) private readonly canvases: CanvasDatabaseService,
  ) {}

  async handle(body: unknown, authorization: string | undefined): Promise<AccessResult> {
    const parsed = parseRpc(body)
    const id = parsed?.id ?? null
    if (!parsed) {
      return {
        status: 400,
        body: rpcError(null, -32600, '无效的 JSON-RPC 请求', { code: 'ASSISTANT_MCP_INVALID_REQUEST' }),
      }
    }
    const token = bearerToken(authorization)
    if (token === undefined) {
      return {
        status: 401,
        body: rpcError(id, -32001, '缺少 MCP 授权令牌', { code: 'ASSISTANT_MCP_TOKEN_MISSING' }),
      }
    }
    const grant = await this.activeGrant(token, id)
    if (!grant.ok) return grant.result
    if (parsed.id === undefined) return { status: 202, body: null }
    return this.dispatch(parsed, grant.grant)
  }

  private async activeGrant(
    token: string,
    id: JsonRpcId | null,
  ): Promise<{ ok: true; grant: AssistantGrantRecord } | { ok: false; result: AccessResult }> {
    const store = await this.assistants.store()
    const grant = await store.findGrantByTokenHash(hashAssistantToken(token))
    if (!grant) {
      return {
        ok: false,
        result: {
          status: 401,
          body: rpcError(id, -32001, 'MCP 授权令牌无效', { code: 'ASSISTANT_MCP_TOKEN_INVALID' }),
        },
      }
    }
    if (grant.status !== 'active') {
      await this.auditSafe(grant, {
        action: 'mcp.auth',
        outcome: 'denied',
        reason: 'ASSISTANT_MCP_GRANT_REVOKED',
        details: {},
      })
      return {
        ok: false,
        result: {
          status: 403,
          body: rpcError(id, -32002, 'MCP 授权已撤销', { code: 'ASSISTANT_MCP_GRANT_REVOKED' }),
        },
      }
    }
    return { ok: true, grant }
  }

  private async dispatch(parsed: ParsedRpc, grant: AssistantGrantRecord): Promise<AccessResult> {
    const id = parsed.id ?? null
    if (parsed.method === 'initialize') {
      return {
        status: 200,
        body: rpcResult(id, {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'optisensus-canvas-assistant', version: '1.0.0' },
        }),
      }
    }
    if (parsed.method === 'ping' || parsed.method === 'notifications/initialized') {
      return { status: 200, body: rpcResult(id, {}) }
    }
    if (parsed.method === 'tools/list') {
      const tools = grantedToolDefinitions(grant.allowedTools).map(mcpToolView)
      return { status: 200, body: rpcResult(id, { tools }) }
    }
    if (parsed.method === 'tools/call') return this.toolsCall(id, parsed.params, grant)
    await this.auditSafe(grant, {
      action: 'mcp.method',
      outcome: 'denied',
      reason: 'METHOD_NOT_FOUND',
      details: { method: parsed.method.slice(0, 64) },
    })
    return {
      status: 200,
      body: rpcError(id, -32601, '方法不受支持', { code: 'ASSISTANT_MCP_METHOD_NOT_FOUND' }),
    }
  }

  private async toolsCall(
    id: JsonRpcId | null,
    params: Record<string, unknown> | undefined,
    grant: AssistantGrantRecord,
  ): Promise<AccessResult> {
    const parsed = parseToolCallParams(params)
    if (!parsed) return { status: 200, body: rpcError(id, -32602, '工具调用参数不合法') }
    if (!toolAuthorized(grant, parsed.name)) return this.deniedTool(id, grant, parsed.name)
    const call: AssistantToolCall = {
      id: `mcp-${randomUUID()}`,
      name: parsed.name,
      arguments: parsed.arguments,
    }
    try {
      const result = await this.executeTool(grant, call)
      return { status: 200, body: rpcResult(id, result) }
    } catch (error) {
      return this.toolFailure(id, grant, call, error)
    }
  }

  private async deniedTool(
    id: JsonRpcId | null,
    grant: AssistantGrantRecord,
    name: string,
  ): Promise<AccessResult> {
    await this.auditSafe(grant, {
      action: 'mcp.tool_call',
      outcome: 'denied',
      toolName: name.slice(0, 64),
      reason: 'ASSISTANT_TOOL_UNAUTHORIZED',
      details: { code: 'ASSISTANT_TOOL_UNAUTHORIZED' },
    })
    return {
      status: 200,
      body: rpcResult(id, toolError('ASSISTANT_TOOL_UNAUTHORIZED', '工具未授权')),
    }
  }

  private async executeTool(grant: AssistantGrantRecord, call: AssistantToolCall) {
    const scope = assistantScopeFromGrant(grant)
    const canvasStore = await this.canvases.store()
    {
      const canvas = await canvasStore.open({
        scope: {
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          ownerNamespace: scope.ownerNamespace,
        },
        projectId: grant.canvasId,
      })
      const beforeDocument = structuredClone(canvas.document)
      const context = createToolContext({
        document: canvas.document,
        canvasId: canvas.id,
        version: canvas.version,
        allowedTools: grant.allowedTools,
        allowedNodeIds: grant.allowedNodeIds,
      })
      planToolCalls(context, [call])
      const result = context.toolResults[0]?.result ?? {}
      if (context.operations.length === 0) {
        await this.audit(grant, {
          action: 'mcp.tool_call',
          outcome: 'ok',
          toolName: call.name,
          details: { kind: 'read' },
        })
        return toolContent(result)
      }
      const store = await this.assistants.store()
      const change = await store.createChange({
        scope,
        canvasId: grant.canvasId,
        grantId: grant.id,
        baseVersion: canvas.version,
        summary: changeSummary(context.operations),
        operations: context.operations,
        beforeDocument,
        afterDocument: context.document,
      })
      await this.audit(grant, {
        action: 'mcp.tool_call',
        outcome: 'ok',
        toolName: call.name,
        changeId: change.id,
        details: { kind: 'write', changeId: change.id },
      })
      return toolContent({ change })
    }
  }

  private async toolFailure(
    id: JsonRpcId | null,
    grant: AssistantGrantRecord,
    call: AssistantToolCall,
    error: unknown,
  ): Promise<AccessResult> {
    if (error instanceof CanvasError) {
      await this.auditSafe(grant, {
        action: 'mcp.tool_call',
        outcome: 'denied',
        toolName: call.name,
        reason: error.code,
        details: { code: error.code },
      })
      return { status: 200, body: rpcResult(id, toolError(error.code, '画布不可用或已变化')) }
    }
    if (!(error instanceof AssistantError)) throw error
    const failure = assistantFailure(error)
    await this.auditSafe(grant, {
      action: 'mcp.tool_call',
      outcome: 'denied',
      toolName: call.name,
      reason: error.code,
      details: { code: error.code, ...(error.toolName ? { toolName: error.toolName } : {}) },
    })
    return {
      status: 200,
      body: rpcResult(id, toolError(failure.code, failure.message)),
    }
  }

  private async audit(
    grant: AssistantGrantRecord,
    entry: {
      action: string
      outcome: 'ok' | 'denied' | 'error'
      reason?: string
      toolName?: string
      changeId?: string
      details: Record<string, unknown>
    },
  ): Promise<void> {
    const store = await this.assistants.store()
    const traceId = currentTraceId()
    const scope: AssistantScope = assistantScopeFromGrant(grant)
    await store.appendAudit({
      scope,
      canvasId: grant.canvasId,
      grantId: grant.id,
      ...entry,
      ...(traceId === undefined ? {} : { traceId }),
    })
    this.guard.log('canvas.assistant.audit', {
      outcome: entry.outcome,
      action: entry.action,
      userId: grant.userId,
      workspaceId: grant.workspaceId,
      workbench: grant.workbench,
      canvasId: grant.canvasId,
      grantId: grant.id,
      ...(entry.toolName ? { toolName: entry.toolName } : {}),
      ...(entry.changeId ? { changeId: entry.changeId } : {}),
      ...(entry.reason ? { code: entry.reason } : {}),
    })
  }

  private async auditSafe(grant: AssistantGrantRecord, entry: Parameters<McpCanvasService['audit']>[1]) {
    try {
      await this.audit(grant, entry)
    } catch {
      // 审计失败不覆盖原始拒绝原因。
    }
  }
}
