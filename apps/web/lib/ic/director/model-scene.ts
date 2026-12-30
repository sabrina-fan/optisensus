import {
  Box3,
  Group,
  LoadingManager,
  Mesh,
  Texture,
  TextureLoader,
  Vector3,
  DoubleSide,
  type Object3D,
  type Material,
} from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js'
import { parseObj } from './geometry.ts'
export type ModelFile = { name: string; bytes: Uint8Array }
import type { AssetKind } from './model.ts'

function decode(file: ModelFile) {
  return new TextDecoder('utf8', { fatal: true }).decode(file.bytes)
}
function lookup(files: ModelFile[], name: string, label: string) {
  const base = name.replaceAll('\\', '/').split('/').at(-1)
  const file = files.find((f) => f.name.toLowerCase() === base?.toLowerCase())
  if (!file || name.includes('://')) throw new Error('缺少' + label + '：' + name)
  return file
}
async function textureSource(url: string, files: ModelFile[]) {
  if (url.startsWith('blob:') || /^data:image\/(png|jpe?g|webp);base64,/iu.test(url)) {
    try {
      return await (await fetch(url)).blob()
    } finally {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    }
  }
  const file = lookup(files, url, '纹理')
  if (!/\.(png|jpe?g|webp)$/iu.test(file.name)) throw new Error('纹理仅支持 PNG、JPEG、WebP')
  return new Blob([new Uint8Array(file.bytes)])
}
async function bindTexture(texture: Texture, url: string, files: ModelFile[], images: Map<string, Blob>) {
  const blob = await textureSource(url, files)
  texture.userData.url = url
  images.set(texture.source.uuid, blob)
  if (typeof Image === 'undefined') return
  const src = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = src
    await image.decode()
    if (image.width * image.height > 4096 * 4096) throw new Error('纹理尺寸过大')
    texture.image = image
    texture.needsUpdate = true
  } catch {
    throw new Error('纹理解码失败或尺寸过大：' + url.slice(0, 90))
  } finally {
    URL.revokeObjectURL(src)
  }
}
class LocalTextures extends TextureLoader {
  files: ModelFile[] = []
  images = new Map<string, Blob>()
  pending: Promise<void>[] = []
  override load(url: string) {
    const texture = new Texture<HTMLImageElement>()
    this.pending.push(bindTexture(texture, url, this.files, this.images))
    return texture
  }
}
function validDiffuse(args: string[]) {
  return args.length === 3 && args.map(Number).every(Number.isFinite)
}
function checkLibrary(text: string) {
  const names = new Set<string>()
  for (const line of text.split(/\r?\n/u)) {
    const [key, ...args] = line.trim().split(/\s+/u)
    if (key === 'newmtl') {
      const name = args.join(' ')
      if (!name || names.has(name)) throw new Error('材质名称为空或重复')
      names.add(name)
    }
    if (key === 'Kd' && !validDiffuse(args)) throw new Error('材质颜色无效')
    if (key?.startsWith('map_') && !args.length) throw new Error('缺少纹理文件名')
  }
}
function checkMappedFaces(text: string, mtl: string) {
  const mapped = new Set<string>()
  let current = ''
  for (const line of mtl.split(/\r?\n/u)) {
    const [key, ...args] = line.trim().split(/\s+/u)
    if (key === 'newmtl') current = args.join(' ')
    if (/^(map_|norm|bump)/iu.test(key ?? '')) mapped.add(current)
  }
  current = ''
  for (const line of text.split(/\r?\n/u)) {
    const [key, ...args] = line.trim().split(/\s+/u)
    if (key === 'usemtl') current = args.join(' ')
    if (key === 'f' && mapped.has(current) && args.some((v) => !v.split('/')[1]))
      throw new Error('纹理缺少 UV')
  }
}
function objScene(file: ModelFile, files: ModelFile[], manager: LoadingManager, known: boolean) {
  const text = decode(file).replace(/#.*$/gmu, '')
  parseObj(text)
  const libraries = Array.from(text.matchAll(/^\s*mtllib[ \t]+(.+)$/gmu), (m) => m[1]!.trim())
  const mtl = known
    ? 'newmtl synthetic-default\nKd 0.92 0.56 0.16'
    : libraries.map((name) => decode(lookup(files, name, '材质库')).replace(/#.*$/gmu, '')).join('\n')
  if (/^\s*(?:map_(?!Kd|Ks|Ke|d|bump)\w+|disp|refl)\b/imu.test(mtl))
    throw new Error('材质库包含不支持的贴图通道')

  checkLibrary(mtl)
  const catalog = new MTLLoader(manager).parse(mtl, '')
  for (const match of text.matchAll(/^\s*usemtl[ \t]+(.+)$/gmu)) {
    const name = match[1]!.trim()
    if (!Object.hasOwn(catalog.materialsInfo, name)) throw new Error('缺少材质：' + name)
  }
  checkMappedFaces(text, mtl)
  const loader = new OBJLoader(manager)
  if (mtl) loader.setMaterials(catalog)
  return loader.parse(text)
}
export async function parseExternal(
  file: ModelFile,
  files: ModelFile[],
  known: boolean,
  images = new Map<string, Blob>(),
) {
  const manager = new LoadingManager()
  const textures = new LocalTextures(manager)
  textures.files = files
  textures.images = images
  manager.addHandler(/.*/u, textures)
  manager.setURLModifier(() => {
    throw new Error('禁止请求外部资源')
  })
  try {
    if (/\.obj$/iu.test(file.name)) return objScene(file, files, manager, known)
    if (!/\.fbx$/iu.test(file.name)) throw new Error('只允许导入 OBJ / FBX')
    return new FBXLoader(manager).parse(new Uint8Array(file.bytes).buffer, '')
  } finally {
    await Promise.all(textures.pending)
  }
}
export function isMesh(part: Object3D): part is Mesh {
  return part instanceof Mesh
}
function checkTexture(texture: Texture) {
  if (typeof Image === 'undefined') {
    if (!texture.userData.url) throw new Error('纹理数据缺失')
    return
  }
  const image: unknown = texture.image
  if (!(image instanceof HTMLImageElement) || !image.naturalWidth || !image.naturalHeight)
    throw new Error('纹理数据缺失')
  if (image.naturalWidth * image.naturalHeight > 4096 * 4096) throw new Error('纹理尺寸过大')
}
function inspectMaterial(material: Material, uv: boolean) {
  material.side = DoubleSide
  const textures = Object.values(material).filter((v) => v instanceof Texture)
  if (textures.length && !uv) throw new Error('纹理缺少 UV')
  for (const tex of textures) checkTexture(tex)
  return textures.length
}
function validatedSlots(part: Mesh) {
  const geometry = part.geometry
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (const attribute of [position, uv, geometry.getAttribute('normal')]) {
    if (attribute && (attribute.count !== position.count || !attribute.array.every(Number.isFinite)))
      throw new Error('顶点、法线或 UV 无效')
  }
  const slots: Material[] = Array.isArray(part.material) ? part.material : [part.material]
  if (!slots.length || geometry.groups.some((g) => !slots[g.materialIndex ?? 0]))
    throw new Error('网格缺少材质')

  return slots
}
function checkLimits(count: number, vertices: number, triangles: number) {
  if (count % 3 || vertices > 120000 || triangles > 40000) throw new Error('网格超限或不完整')
}
export function prepareScene(scene: Object3D, kind: AssetKind) {
  let vertices = 0,
    triangles = 0,
    normals = 0,
    uvs = 0,
    textures = 0
  const materials = new Set<Material>()
  scene.traverseVisible((part) => {
    if (!isMesh(part)) return
    const geometry = part.geometry
    const position = geometry.getAttribute('position')
    const count = geometry.index?.count ?? position.count
    vertices += position.count
    triangles += count / 3
    checkLimits(count, vertices, triangles)
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
    const uv = geometry.getAttribute('uv')
    normals += geometry.getAttribute('normal').count
    uvs += uv?.count ?? 0
    const slots = validatedSlots(part)
    for (const mat of slots) {
      const maps = inspectMaterial(mat, !!uv)
      if (!materials.has(mat)) textures += maps
      materials.add(mat)
    }
  })
  const box = new Box3().setFromObject(scene)
  const size = box.getSize(new Vector3())
  const scale = (kind === 'character' ? 1.8 : 1.25) / (size.y || Math.max(size.x, size.z))
  if (!triangles || !Number.isFinite(scale)) throw new Error('模型不含有效三角面')
  const center = box.getCenter(new Vector3())
  const root = new Group()
  root.scale.setScalar(scale)
  root.position.set(-center.x, -box.min.y, -center.z).multiplyScalar(scale)
  root.add(scene)
  const stats = { vertices, triangles, normals, uvs, textures, materials: materials.size }
  return {
    mesh: { scene: root, vertices: [], triangles: [] },
    stats,
    notice: `${triangles} 面 · ${materials.size} 材质 · ${textures} 贴图`,
  }
}
