// Original Optisensus geometry. Run from apps/web with node scripts/ic-005-character.mts.
import { writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { mannequin } from '../app/ic-005/director-lab/mannequin.ts'
import { BufferGeometry, Float32BufferAttribute } from 'three'

const actor = mannequin({ body: 'standard', pose: 'stand' })
const geometry = new BufferGeometry()
geometry.setAttribute('position', new Float32BufferAttribute(actor.vertices.flat(), 3))
geometry.setIndex(actor.triangles.flat())
geometry.computeVertexNormals()
geometry.computeBoundingBox()
const parts = [
  Buffer.from(geometry.getAttribute('position').array.buffer),
  Buffer.from(geometry.getAttribute('normal').array.buffer),
  Buffer.from(new Uint32Array(actor.triangles.flat()).buffer),
]
const binary = Buffer.concat(parts)
const box = geometry.boundingBox!
const gltf = {
  asset: { version: '2.0', generator: 'Optisensus IC-005 procedural mannequin' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
  materials: [
    {
      name: 'Ocean',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [0.05, 0.48, 0.85, 1],
        metallicFactor: 0,
        roughnessFactor: 0.64,
      },
    },
  ],
  buffers: [{ byteLength: binary.length }],
  bufferViews: parts.map((p, i) => ({
    buffer: 0,
    byteLength: p.length,
    byteOffset: parts.slice(0, i).reduce((a, b) => a + b.length, 0),
  })),
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: actor.vertices.length,
      type: 'VEC3',
      min: box.min.toArray(),
      max: box.max.toArray(),
    },
    { bufferView: 1, componentType: 5126, count: actor.vertices.length, type: 'VEC3' },
    { bufferView: 2, componentType: 5125, count: actor.triangles.length * 3, type: 'SCALAR' },
  ],
}
const json = JSON.stringify(gltf)
const bytes = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
function words(...values: number[]) {
  const result = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => result.writeUInt32LE(v, i * 4))
  return result
}
const file = Buffer.concat([
  words(0x46546c67, 2, 28 + bytes.length + binary.length, bytes.length, 0x4e4f534a),
  bytes,
  words(binary.length, 0x004e4942),
  binary,
])
const dir = new URL('../public/ic-005/models/', import.meta.url)
await mkdir(dir, { recursive: true })
await writeFile(new URL('director-mannequin-original.glb', dir), file)
console.log(file.length, createHash('sha256').update(file).digest('hex'))
