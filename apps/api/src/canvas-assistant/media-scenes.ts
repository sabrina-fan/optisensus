import { isRecord } from '../mp-005-contract.js'
import { fields, identifier, invalidMedia } from './media-fields.js'
type Data = Record<string, unknown>
const text = { type: 'string' }
const words = { heading: text, body: text }
function scenes(properties: Data, maxItems: number) {
  return {
    type: 'array',
    minItems: 1,
    maxItems,
    items: {
      type: 'object',
      additionalProperties: false,
      properties: { ...words, ...properties },
      required: ['heading', 'body'],
    },
  }
}
export const dimensions = new Map([
  ['9:16', { width: 720, height: 1280 }],
  ['16:9', { width: 1280, height: 720 }],
  ['1:1', { width: 1080, height: 1080 }],
  ['4:5', { width: 1080, height: 1350 }],
])
export const renderProperties = {
  ratio: { type: 'string', enum: [...dimensions.keys()] },
  sourceNodeIds: {
    type: 'array',
    items: text,
    maxItems: 12,
    description: '按顺序为未指定画面的分镜绑定已授权图片或视频',
  },
  title: text,
  format: { type: 'string', enum: ['video', 'carousel'] },
  voice: { type: 'string', enum: ['silent'] },
  script: text,
  style: { type: 'string', enum: ['signal', 'dissolve'] },
  scenes: scenes(
    { seconds: { type: 'number', minimum: 1, maximum: 30 }, mediaNodeId: text, audioNodeId: text },
    12,
  ),
}
const controls = {
  mediaNodeId: text,
  hideText: { type: 'boolean' },
  amount: { type: 'integer', minimum: 0, maximum: 100 },
  camera: { type: 'string', enum: ['follow', 'fixed', 'push', 'pull', 'left', 'right', 'up', 'down'] },
  transition: { type: 'string', enum: ['cut', 'dissolve', 'fade', 'wipe', 'slide', 'zoom'] },
  frames: { type: 'integer', minimum: 0, maximum: 30 },
  direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] },
}
export const remakeProperties = {
  title: text,
  referenceNodeId: text,
  sound: { type: 'string', enum: ['original', 'silent'] },
  volume: { type: 'integer', minimum: 0, maximum: 100 },
  scenes: scenes(controls, 60),
}
export const checkProperties = {
  projectName: text,
  files: { type: 'object', additionalProperties: text },
  entryFile: text,
  outputName: text,
  checkOnly: { type: 'boolean', enum: [true] },
}

function stringOf(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max) return invalidMedia()
  return value
}
export function checkFiles(args: Data) {
  fields(args, Object.keys(checkProperties))
  if (args.checkOnly !== true || !isRecord(args.files)) return invalidMedia()
  const entry = identifier(args.entryFile)
  const files = Object.entries(args.files)
  if (!Object.hasOwn(args.files, entry) || !entry.match(/\.(svml|svrun)$/u) || files.length > 12)
    return invalidMedia()
  if (args.projectName !== undefined) stringOf(args.projectName, 60)
  if (args.outputName !== undefined && !/^[\w-]+\.mp4$/u.test(identifier(args.outputName))) invalidMedia()
  return files.map(([name, value]) => {
    if (!/^[\w-]+\.(svml|svs|svrun)$/u.test(name)) return invalidMedia()
    const content = stringOf(value, 32000)
    if (/\.\.|\\|:\/\/|<script|file:|=\s*["']\//iu.test(content)) invalidMedia()
    return { name, content }
  })
}

function renderScene(value: unknown) {
  const scene = fields(value, ['heading', 'body', 'seconds', 'mediaNodeId', 'audioNodeId'])
  if (!stringOf(scene.heading, 42).trim()) invalidMedia()
  stringOf(scene.body, 140)
  const { seconds = 3 } = scene
  if (typeof seconds !== 'number' || seconds < 1 || seconds > 30) invalidMedia()
  return {
    heading: scene.heading,
    body: scene.body,
    seconds,
    media: scene.mediaNodeId === undefined ? null : identifier(scene.mediaNodeId),
    audio: scene.audioNodeId === undefined ? null : identifier(scene.audioNodeId),
  }
}
export function renderScenes(args: Data) {
  fields(args, Object.keys(renderProperties))
  if (!stringOf(args.title, 60).trim() || (args.format !== 'video' && args.format !== 'carousel'))
    invalidMedia()
  validateRenderStyle(args)
  return mapSources(args)
}
function mapSources(args: Data) {
  const sources = args.sourceNodeIds ?? []
  if (!Array.isArray(sources) || sources.length > 12) return invalidMedia()
  const ids = sources.map(identifier)
  const list = sceneList(args.scenes, 12).map(renderScene)
  for (const scene of list) {
    if (!scene.media) scene.media = ids.shift() ?? null
  }
  if (ids.length || list.reduce((sum, scene) => sum + scene.seconds, 0) > 180) invalidMedia()
  return list
}
function validateRenderStyle(args: Data) {
  optionalEnum(args.ratio, renderProperties.ratio.enum)
  if (args.voice !== undefined && args.voice !== 'silent') invalidMedia()
  if (args.style !== undefined && args.style !== 'signal' && args.style !== 'dissolve') invalidMedia()
  if (args.script !== undefined) stringOf(args.script, 2000)
}
function sceneList(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || !value.length || value.length > max) return invalidMedia()
  return value
}
function optionalInt(value: unknown, max: number) {
  if (
    value !== undefined &&
    (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max)
  )
    invalidMedia()
}
function optionalEnum(value: unknown, choices: string[]) {
  if (value !== undefined && (typeof value !== 'string' || !choices.includes(value))) invalidMedia()
}
export function remakeScenes(args: Data) {
  fields(args, Object.keys(remakeProperties))
  if (args.title !== undefined) stringOf(args.title, 60)
  optionalEnum(args.sound, remakeProperties.sound.enum)
  optionalInt(args.volume, 100)
  return sceneList(args.scenes, 60).map((value, index) => {
    const scene = fields(value, ['heading', 'body', ...Object.keys(controls)])
    if (scene.hideText !== undefined && typeof scene.hideText !== 'boolean') invalidMedia()
    optionalInt(scene.amount, 100)
    optionalInt(scene.frames, 30)
    optionalEnum(scene.camera, controls.camera.enum)
    optionalEnum(scene.transition, controls.transition.enum)
    optionalEnum(scene.direction, controls.direction.enum)
    const heading = stringOf(scene.heading, 120)
    const body = stringOf(scene.body, 600)
    const { frames, mediaNodeId, ...rest } = scene
    return {
      media: mediaNodeId === undefined ? null : identifier(mediaNodeId),
      patch: { ...rest, heading, body, index, ...(frames === undefined ? {} : { transitionFrames: frames }) },
    }
  })
}
