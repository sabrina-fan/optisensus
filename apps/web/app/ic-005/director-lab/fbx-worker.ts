import { parseExternal, prepareScene, type ModelFile } from './model-scene.ts'

// The official loader emits warnings for unsupported material slots and layered textures.
// Keep those warnings local to this one-shot worker and reject lossy conversions.
const warnings: string[] = []
console.warn = (...args: unknown[]) => {
  const warning = args.join(' ')
  if (/material|texture|\bmap\b|image|normal|\buv\b/iu.test(warning)) warnings.push(warning)
}

async function serialize(file: ModelFile, files: ModelFile[]) {
  const images = new Map<string, Blob>()
  const scene = await parseExternal(file, files, false, images)
  if (warnings.length) throw new Error('FBX 材质无法完整读取：' + warnings[0])
  const { stats } = prepareScene(scene, 'model')
  if (stats.textures < images.size) throw new Error('FBX 存在未绑定贴图')
  const result = scene.toJSON()
  return { result, images }
}
self.onmessage = (event: MessageEvent<{ file: ModelFile; files: ModelFile[] }>) => {
  void serialize(event.data.file, event.data.files).then(
    (payload) => self.postMessage(payload),
    (error: unknown) => self.postMessage({ error: String(error) }),
  )
}
