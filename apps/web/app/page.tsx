'use client'

import { ActionButton, AppShell } from '@optisensus/ui'
import { useCallback, useEffect, useState } from 'react'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../lib/shell-config.ts'

type StatusPayload = {
  status?: string
  workerReady?: boolean
  traceId?: string
  code?: string
  message?: string
  service?: string
  retryable?: boolean
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const responseInvalid: View = {
  state: 'unavailable',
  title: '业务响应异常',
  message: '业务响应异常，请稍后重试。',
}

type View = {
  state: 'loading' | 'ready' | 'not_ready' | 'unavailable'
  title: string
  message: string
}

const loading: View = {
  state: 'loading',
  title: '检查中…',
  message: '正在经业务 API 检查中台与执行进程状态。',
}

const fallbackMessages: Record<string, View> = {
  WORKER_NOT_READY: {
    state: 'not_ready',
    title: '执行进程未就绪',
    message: '执行进程未就绪',
  },
  PLATFORM_UNAVAILABLE: {
    state: 'unavailable',
    title: '中台服务不可用',
    message: '中台服务不可用，请稍后重试。',
  },
  BUSINESS_API_UNAVAILABLE: {
    state: 'unavailable',
    title: '业务服务不可用',
    message: '业务服务不可用，请稍后重试。',
  },
  PLATFORM_RESPONSE_INVALID: {
    state: 'unavailable',
    title: '中台响应异常',
    message: '中台服务响应异常，请稍后重试。',
  },
  BUSINESS_API_RESPONSE_INVALID: {
    state: 'unavailable',
    title: '业务响应异常',
    message: '业务响应异常，请稍后重试。',
  },
}

function messageCode(body: StatusPayload): string {
  if (body.code === 'WORKER_NOT_READY' || body.status === 'not_ready') {
    return 'WORKER_NOT_READY'
  }
  return body.code ?? ''
}

function validTrace(body: StatusPayload) {
  return typeof body.traceId === 'string' && uuid.test(body.traceId)
}

function validMessage(body: StatusPayload) {
  return typeof body.message === 'string' && body.message.trim().length > 0
}

function validReady(httpStatus: number, body: StatusPayload) {
  return (
    httpStatus === 200 &&
    body.status === 'ready' &&
    body.workerReady === true &&
    body.code === undefined &&
    body.message === undefined &&
    body.retryable === undefined &&
    validTrace(body) &&
    body.service === 'optisensus-api'
  )
}

function validWorker(httpStatus: number, body: StatusPayload) {
  return (
    httpStatus === 503 &&
    body.status === 'not_ready' &&
    body.workerReady === false &&
    body.code === 'WORKER_NOT_READY' &&
    validMessage(body) &&
    body.retryable === true &&
    validTrace(body) &&
    body.service === 'optisensus-api'
  )
}

function validFailure(
  httpStatus: number,
  body: StatusPayload,
  code: string,
  expectedStatus: number,
  service: string,
) {
  return (
    httpStatus === expectedStatus &&
    body.status === 'unavailable' &&
    body.workerReady === false &&
    body.code === code &&
    validMessage(body) &&
    body.retryable === true &&
    validTrace(body) &&
    body.service === service
  )
}

function validPayload(httpStatus: number, body: StatusPayload) {
  return (
    validReady(httpStatus, body) ||
    validWorker(httpStatus, body) ||
    validFailure(httpStatus, body, 'PLATFORM_UNAVAILABLE', 503, 'optisensus-api') ||
    validFailure(httpStatus, body, 'PLATFORM_RESPONSE_INVALID', 502, 'optisensus-api') ||
    validFailure(httpStatus, body, 'BUSINESS_API_UNAVAILABLE', 503, 'optisensus-web') ||
    validFailure(httpStatus, body, 'BUSINESS_API_RESPONSE_INVALID', 502, 'optisensus-web')
  )
}

function describe(body: StatusPayload): View {
  if (body.status === 'ready' && body.workerReady === true) {
    return { state: 'ready', title: '服务正常', message: '中台就绪，执行进程可用。' }
  }
  const known = fallbackMessages[messageCode(body)] ?? {
    state: 'unavailable',
    title: '服务暂不可用',
    message: '服务暂不可用，请稍后重试。',
  }
  return { ...known, message: validMessage(body) ? body.message! : known.message }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validFields(body: Record<string, unknown>) {
  const strings = ['status', 'traceId', 'code', 'message', 'service']
  const booleans = ['workerReady', 'retryable']
  return (
    strings.every((key) => body[key] === undefined || typeof body[key] === 'string') &&
    booleans.every((key) => body[key] === undefined || typeof body[key] === 'boolean')
  )
}

function parsePayload(value: unknown): StatusPayload | undefined {
  if (!isRecord(value) || !validFields(value)) return undefined
  return value as StatusPayload
}

async function readStatus(): Promise<{ view: View; body: StatusPayload }> {
  let response: Response
  try {
    response = await fetch('/api/status', { cache: 'no-store' })
  } catch {
    return {
      view: {
        state: 'unavailable',
        title: '业务服务不可用',
        message: '无法连接业务入口，请稍后重试。',
      },
      body: {},
    }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  const body = parsePayload(payload)
  if (!body || !validPayload(response.status, body)) {
    return { view: responseInvalid, body: {} }
  }
  return { view: describe(body), body }
}

function StatusHeader({ view }: { view: View }) {
  return (
    <header className="head">
      <div>
        <p className="eyebrow">OPTISENSUS / SERVICE CHECK</p>
        <h1 id="page-title">两仓服务就绪检查</h1>
        <p className="lede">
          从 Next.js 页面经 NestJS + Fastify 业务 API，检查独立中台与执行进程状态。浏览器只访问业务入口。
        </p>
      </div>
      <span className={`badge badge-${view.state}`}>{view.title}</span>
    </header>
  )
}

function StatusPanel({ view, checking, onRetry }: { view: View; checking: boolean; onRetry: () => void }) {
  return (
    <div className={`status status-${view.state}`} data-state={view.state}>
      <div className="status-main">
        {view.state === 'loading' ? <span className="os-spinner status-spinner" aria-hidden="true" /> : null}
        <div className="status-copy" aria-live="polite">
          <span className="label">当前状态</span>
          <strong data-testid="service-status" data-state={view.state}>
            {view.title}
          </strong>
          <p data-testid="service-message">{view.message}</p>
        </div>
      </div>
      <ActionButton
        type="button"
        variant="primary"
        label="重试检查"
        busyLabel="检查中…"
        busy={checking}
        testId="retry-button"
        onClick={onRetry}
      />
    </div>
  )
}

function StatusMeta({ body, ready }: { body: StatusPayload; ready: boolean }) {
  return (
    <dl className="meta">
      <div>
        <dt>traceId</dt>
        <dd>
          <code data-testid="trace-id">{body.traceId ?? '—'}</code>
        </dd>
      </div>
      <div>
        <dt>响应代码</dt>
        <dd>
          {body.code ? (
            <code data-testid="error-code">{body.code}</code>
          ) : (
            <span>{ready ? '就绪' : '—'}</span>
          )}
        </dd>
      </div>
      <div>
        <dt>调用链</dt>
        <dd>Next.js → NestJS + Fastify → 中台 HTTP</dd>
      </div>
    </dl>
  )
}

export default function Home() {
  const [view, setView] = useState<View>(loading)
  const [body, setBody] = useState<StatusPayload>({})
  const [checking, setChecking] = useState(true)

  const check = useCallback(async () => {
    setChecking(true)
    setView(loading)
    try {
      const result = await readStatus()
      setBody(result.body)
      setView(result.view)
    } catch {
      setBody({})
      setView(responseInvalid)
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="service-check-shell">
      <section className="os-card service-card" aria-labelledby="page-title">
        <StatusHeader view={view} />
        <StatusPanel
          view={view}
          checking={checking}
          onRetry={() => {
            void check()
          }}
        />
        <StatusMeta body={body} ready={view.state === 'ready'} />
      </section>
    </AppShell>
  )
}
