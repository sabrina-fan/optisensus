import { execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'
import { once } from 'node:events'
import type { TestContext } from 'node:test'
import { purposes, type Kind } from './qa-runtime-mediakit-loop.mts'
export const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex')
function media(source: string, args: string[]) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', source, ...args, 'pipe:1'], {
    timeout: 12000,
    maxBuffer: 8000000,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
}
function tone(f: number) {
  const b = media('sine=frequency=' + f + ':sample_rate=16000:duration=3', [
    '-ac',
    '1',
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-c:a',
    'pcm_s16le',
    '-f',
    'wav',
  ])
  b.writeUInt32LE(b.length - 8, 4)
  b.writeUInt32LE(b.length - 44, 40)
  return b
}
function inBox(f: number, x: number, y: number, left: number) {
  return f < 60 && x >= left && x < left + 100 && y >= 32 && y < 160
}
function texture(near: boolean, f: number, tile: number) {
  return near ? 160 + tile * 84 : f >= 60 ? 110 : (f < 30 ? 24 : 75) + tile * 20
}
export function clip(depth: boolean) {
  const frames = Buffer.alloc(480 * 270 * 90)
  for (let f = 0; f < 90; f++) {
    const left = 20 + 2 * (f % 30)
    for (let y = 0; y < 270; y++)
      for (let x = 0; x < 480; x++) {
        const near = inBox(f, x, y, left)
        const tile = (((near ? x - left : x) >> 3) ^ (y >> 3)) & 1
        const color = texture(near, f, tile)
        frames[(f * 270 + y) * 480 + x] = depth ? (near ? 230 : 14) : color
      }
  }
  const codec = depth
    ? ['libx265', '-x265-params', 'pools=none:frame-threads=1:log-level=error']
    : ['libx264']
  return execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-s',
      '480x270',
      '-pix_fmt',
      'gray',
      '-r',
      '30',
      '-i',
      'pipe:0',
      '-c:v',
      ...codec,
      '-threads',
      '1',
      '-bf',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { input: frames, timeout: 15000, maxBuffer: 8000000 },
  )
}
function validateFields(id: string, body: Record<string, string>) {
  const fields =
    id === 'video-depth'
      ? ['client_token', 'model', 'video_url']
      : id === 'separate-voice'
        ? ['audio_url', 'client_token', 'output_format', 'scene']
        : ['audio_url', 'client_token']
  if (Object.keys(body).sort().join() !== fields.join() || !body.client_token) throw Error('fields')
  if (id === 'video-depth' && body.model !== 'standard') throw Error('depth')
  if (id === 'separate-voice' && (body.scene !== 'Audio' || body.output_format !== 'wav'))
    throw Error('scene')
}
async function readSource(req: IncomingMessage, id: string, storage: string) {
  const body = (await json(req)) as Record<string, string>
  validateFields(id, body)
  const source = new URL(body.video_url ?? body.audio_url ?? '')
  if (source.origin !== storage || source.hostname !== '127.0.0.1') throw Error('origin')
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(6000) })
  if (!response.ok) throw Error('read')
  return digest(Buffer.from(await response.arrayBuffer()))
}
function fixture() {
  const secret = randomUUID()
  const files = new Map([
    ['depth', clip(true)],
    ['voice', tone(440)],
    ['background', tone(220)],
  ])
  const tasks = new Map<string, Kind>()
  const downloads = new Set<string>()
  const inputs = new Map<Kind, string>()
  const issues: string[] = []
  const origin = '',
    storage = ''
  return { secret, files, tasks, downloads, inputs, issues, origin, storage }
}
type Fixture = ReturnType<typeof fixture>
function reply(origin: string, kind: Kind) {
  const link = (id: string) => origin + '/media/' + id

  if (kind === 'video-depth') return { duration: 3, video_url: link('depth') }
  if (kind === 'separate-voice')
    return { duration: 3, voice_audio_url: link('voice'), background_audio_url: link('background') }
  return {
    duration: 3,
    segment_count: 2,
    voice_segments: [
      { start_time: 0.25, end_time: 1.12 },
      { start_time: 1.05, end_time: 2.88 },
    ],
  }
}
function sendFile(res: ServerResponse, id: string, file: Buffer) {
  return res
    .writeHead(200, {
      'content-type': id === 'depth' ? 'video/mp4' : 'audio/wav',
      'content-length': file.length,
    })
    .end(file)
}

async function handle(req: IncomingMessage, res: ServerResponse, v: Fixture) {
  const { origin, secret, tasks, files, inputs, downloads } = v
  const path = new URL(req.url ?? '/', origin).pathname
  const send = (data: unknown) =>
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  const id = path.split('/').at(-1) ?? ''
  const file = files.get(id)
  if (file) {
    if (!validDownload(req, path, id)) throw Error('download')
    downloads.add(id)
    return sendFile(res, id, file)
  }
  if (req.headers.authorization !== 'Bearer ' + secret) throw Error('authorization')
  const task = tasks.get(id)
  if (req.method === 'GET' && task && path === '/api/v1/tasks/' + id)
    return send({ success: true, task_id: id, status: 'completed', result: reply(origin, task) })
  if (!isSubmit(req, path, id)) throw Error('route')
  inputs.set(id, await readSource(req, id, v.storage))
  const task_id = 'job-' + (tasks.size + 1)
  tasks.set(task_id, id)
  return send({ success: true, task_id })
}

function isSubmit(req: IncomingMessage, path: string, id: string): id is Kind {
  return req.method === 'POST' && path === '/api/v1/tools/' + id && Object.hasOwn(purposes, id)
}
export async function vendor(t: TestContext) {
  const v = fixture()
  const server = createServer(
    (req, res) =>
      void handle(req, res, v).catch(() => {
        v.issues.push('invalid vendor exchange')
        res.writeHead(400).end()
      }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening', { signal: AbortSignal.timeout(3000) })
  t.after(
    () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  )
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('listen')
  v.origin = 'http://127.0.0.1:' + addr.port
  return {
    ...v,
    audio: tone(330),
    connect: (url: string) => {
      v.storage = new URL(url).origin
    },
  }
}

function validDownload(req: IncomingMessage, path: string, id: string) {
  return path === '/media/' + id && req.method === 'GET' && !req.headers.authorization
}
