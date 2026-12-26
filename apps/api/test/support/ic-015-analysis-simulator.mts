import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { isDeepStrictEqual } from 'node:util'
import { parseAnalysisOptions } from '../../src/mp-006-contract.ts'
import { authenticate } from './mp-005-simulator-auth.mts'
import { header, readJson, sendJson, sendProblem, traceOf } from './mp-005-simulator-http.mts'
import { handleSimulatorRequest } from './mp-005-simulator-routes.mts'
import { createSimulatorState } from './mp-005-simulator-state.mts'
import {
  SimHttpError,
  type SimRequestRecord,
  type SimulatorOptions,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { startMp005Simulator } from './mp-005-simulator.mts'
import { analysisView } from './mp-006-simulator-analysis-view.mts'
import {
  VERSION,
  assertContextMatches,
  invalid,
  isRecord,
  parseSubmitBase,
  recordKey,
} from './mp-006-simulator-shared.mts'

const analyses = '/v1/speech/analyses'

function optionsOf(raw: unknown) {
  const options = raw === undefined ? {} : parseAnalysisOptions(raw)
  if (!options) invalid()
  return {
    silence: { noiseDb: -40, minDurationMs: 1500, ...options.silence },
    voice: { frameMs: 20, energyDb: -40, minVoiceMs: 160, minSilenceMs: 250, padMs: 60, ...options.voice },
  }
}

function parseLookup(record: SimRequestRecord) {
  const { claims, body } = record
  if (!claims || !isRecord(body) || !isRecord(body.source) || !isRecord(body.source.readGrant)) invalid()
  const grant = body.source.readGrant
  const parsed = parseSubmitBase(
    body,
    ['normalization', 'analysis'],
    !('url' in grant || 'expiresAt' in grant),
  )
  assertContextMatches(parsed.context, claims, traceOf(record))
  const analysisOptions = optionsOf(body.analysis)
  return { parsed, claims, analysisOptions }
}

function original(state: SimulatorState, record: SimRequestRecord) {
  const { parsed, claims, analysisOptions } = parseLookup(record)
  const id = state.speech.analysisIdempotency.get(recordKey(claims, parsed.idempotencyKey))
  const saved = id && state.speech.analyses.get(id)
  if (!saved || saved.actorId !== claims.actorId || saved.ownerNamespace !== claims.ownerNamespace)
    throw new SimHttpError(404, 'SPEECH_NOT_FOUND')
  const { context: _context, ...request } = parsed
  const { idempotencyKey, source, normalization, purpose, profileKey, parameters } = saved
  if (
    !isDeepStrictEqual(request, { idempotencyKey, source, normalization, purpose, profileKey, parameters }) ||
    !isDeepStrictEqual(analysisOptions, saved.analysisOptions)
  )
    throw new SimHttpError(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  return analysisView(saved, state.speech.analysisOutcome)
}

async function receive(state: SimulatorState, req: IncomingMessage, res: ServerResponse, lookup: boolean) {
  const record: SimRequestRecord = {
    method: req.method ?? 'GET',
    path: req.url ?? '',
    search: '',
    headers: {},
    traceHeader: header(req, 'x-trace-id'),
  }
  state.requests.push(record)
  const traceId = traceOf(record)
  try {
    if (record.method !== 'POST') throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
    record.claims = authenticate(req, state, lookup ? 'speech.read' : 'speech.execute')
    record.body = await readJson(req)
    if (!lookup) {
      req.socket.destroy()
      return
    }
    const failure = state.speechFailures.shift()
    if (failure) throw new SimHttpError(failure.status, failure.code)
    sendJson(res, 200, { contractVersion: VERSION, traceId, analysis: original(state, record) })
  } catch (error) {
    if (!(error instanceof SimHttpError)) throw error
    sendProblem(res, error.status, error.code, traceId)
  }
}

// IC-015 单独承载分析路由。受理、按号查询和取消沿用 MP-006 替身，lookup 不推进状态。
export async function startRemakeModelSimulator(options: SimulatorOptions) {
  const model = await startMp005Simulator(options)
  const state = { ...createSimulatorState(options), requests: model.requests }
  let dropBefore = false
  const server = createServer((req, res) => {
    const lookup = req.url === analyses + '/lookup'
    if (lookup || (dropBefore && req.url === analyses)) {
      if (!lookup) dropBefore = false
      void receive(state, req, res, lookup).catch(() => res.destroy())
    } else void handleSimulatorRequest(state, req, res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('缺少分析服务端口')
  return {
    ...model,
    analysisUrl: 'http://127.0.0.1:' + address.port,
    loseNextAnalysisBeforeCommit() {
      dropBefore = true
    },
    loseNextSpeechResponseAfterCommit() {
      state.dropSpeechResponseAfterCommit = true
    },
    failNextSpeech(status: number, code: string) {
      state.speechFailures.push({ status, code })
    },
    setAnalysisScenario(value: typeof state.speech.analysisScenario) {
      state.speech.analysisScenario = value
    },
    setAnalysisOutcome(value: typeof state.speech.analysisOutcome) {
      state.speech.analysisOutcome = value
    },
    setAnalysisDelayMs(value: number) {
      state.speech.analysisDelayMs = value
    },
    async close() {
      server.closeAllConnections()
      await Promise.all([model.close(), new Promise<void>((resolve) => server.close(() => resolve()))])
    },
  }
}
export type RemakeModelSimulator = Awaited<ReturnType<typeof startRemakeModelSimulator>>
