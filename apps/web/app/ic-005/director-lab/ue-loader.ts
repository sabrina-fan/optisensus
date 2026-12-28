import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { SkinnedMesh } from 'three'
import { UE_ACTOR } from './fixtures.ts'
import type { Mesh } from './geometry.ts'

export function actorEndpoint(workspaceId: string, canvasId: string) {
  return '/api/ic/director/actor?' + new URLSearchParams({ workspaceId, canvasId }).toString()
}
async function requestModel(endpoint: string) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      mode: 'same-origin',
      headers: { 'x-director-render': 'ue-v1' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    if (res.status === 403 || res.status === 401) throw new Error('无权加载人偶，请核对登录和项目权限')
    if (res.status === 422) throw new Error('人偶版本不匹配或文件损坏')
    if (!res.ok) throw new Error('人偶资源不可用，请联系管理员核对配置')
    return await res.arrayBuffer()
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') throw new Error('人偶加载超时，请重试')
    throw err
  }
}
export async function loadActor(endpoint: string): Promise<Mesh> {
  if (!endpoint) throw new Error('请从有权编辑的项目画布进入导演台')
  const bytes = await requestModel(endpoint)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const digest = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  if (bytes.byteLength !== UE_ACTOR.bytes || digest !== UE_ACTOR.sha256)
    throw new Error('人偶版本不匹配或文件损坏')
  const { scene } = await new GLTFLoader().parseAsync(bytes, '')
  const skin = scene.getObjectByProperty('isSkinnedMesh', true)
  if (
    !(skin instanceof SkinnedMesh) ||
    skin.skeleton.bones.length !== 67 ||
    !scene.getObjectByName('Bip001_Head_055')
  )
    throw new Error('人偶骨骼或蒙皮无效')
  return { scene, vertices: [], triangles: [] }
}
