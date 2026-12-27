import { LoadingManager, ObjectLoader, type Object3D } from 'three'
import type { ModelFile } from './model-scene.ts'

type Reply =
  | { error: string }
  | { result: { images?: { uuid: string; url: string }[] }; images: Map<string, Blob> }
async function restore(reply: Reply) {
  if ('error' in reply) throw new Error(reply.error)
  const urls = new Set<string>()
  try {
    for (const image of reply.result.images ?? []) {
      const blob = reply.images.get(image.uuid)
      if (!blob) throw new Error('FBX 贴图缺失')
      image.url = URL.createObjectURL(blob)
      urls.add(image.url)
    }
    const manager = new LoadingManager().setURLModifier((url) => {
      if (!urls.has(url)) throw new Error('FBX 不允许外部纹理请求')
      return url
    })
    return await new ObjectLoader(manager).parseAsync(reply.result)
  } finally {
    for (const url of urls) URL.revokeObjectURL(url)
  }
}
export async function importFbx(file: ModelFile, files: ModelFile[]): Promise<Object3D> {
  const worker = new Worker(new URL('./fbx-worker.ts', import.meta.url), { type: 'module' })
  let timer: number | undefined
  try {
    const reply = await new Promise<Reply>((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error('FBX 解析超时')), 12000)
      worker.onerror = () => reject(new Error('FBX 解析失败'))
      worker.onmessage = (event: MessageEvent<Reply>) => resolve(event.data)
      worker.postMessage({ file, files })
    })
    return await restore(reply)
  } finally {
    window.clearTimeout(timer)
    worker.terminate()
  }
}
