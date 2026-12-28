import { BufferAttribute, BufferGeometry } from 'three'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'

const previews = new WeakMap<BufferGeometry, BufferGeometry>()
let available = false
if (MeshoptSimplifier.supported)
  void MeshoptSimplifier.ready.then(
    () => {
      available = true
    },
    () => {
      available = false
    },
  )

// Only replace the triangle list on the preview clone. All skin weights and bone indices stay intact.
export function crowdPreviewGeometry(full: BufferGeometry) {
  const cached = previews.get(full)
  if (cached) return cached
  const positions = full.getAttribute('position')
  const target = 480 * 3
  if (!available || !full.index || full.index.count <= target || !(positions.array instanceof Float32Array))
    return full
  const [indices] = MeshoptSimplifier.simplify(
    new Uint32Array(full.index.array),
    positions.array,
    positions.itemSize,
    target,
    0.05,
    ['Permissive'],
  )
  if (!indices.length) return full
  const preview = new BufferGeometry()
  preview.attributes = { ...full.attributes }
  preview.setIndex(new BufferAttribute(indices, 1))
  previews.set(full, preview)
  return preview
}
