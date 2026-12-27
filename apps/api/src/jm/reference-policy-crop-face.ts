import type { FaceSample } from './reference-media-faces.js'
import type { CropRegion } from './reference-policy-base.ts'
import { JmError } from './errors.ts'

type Size = { width: number; height: number }
function evenFloor(v: number) {
  return 2 * Math.floor(v / 2)
}

export function portraitRegion(samples: FaceSample[], source: Size): CropRegion {
  const primary: CropRegion[] = []
  for (const { faces } of samples) {
    const [first, second] = faces
    if (!first) continue
    if (second && second.width * second.height > first.width * first.height * 0.6) {
      throw new JmError('JM_REFERENCE_INVALID', '人物参考有多张大小相近的人脸，请选择单人视频')
    }
    primary.push(first)
  }
  if (primary.length < 3)
    throw new JmError('JM_REFERENCE_INVALID', '人物参考正脸不足，请选择正脸清晰的单人视频或手动裁切')
  const x = evenFloor(Math.max(0, Math.min(...primary.map((b) => b.x - b.width * 0.23))))
  const y = evenFloor(Math.max(0, Math.min(...primary.map((b) => b.y - b.height * 0.48))))
  const right = Math.max(...primary.map((b) => b.x + b.width * 1.23))
  const bottom = Math.max(...primary.map((b) => b.y + b.height * 1.09))
  return {
    x,
    y,
    width: evenFloor(Math.min(source.width, Math.ceil(right)) - x),
    height: evenFloor(Math.min(source.height, Math.ceil(bottom)) - y),
  }
}

export function shirtRegion(sample: FaceSample, source: Size): CropRegion | null {
  const [face] = sample.faces
  if (!face || sample.faces.length !== 1) return null
  const x = Math.max(0, Math.round(face.x - face.width * 0.95))
  const y = Math.max(0, Math.round(face.y + face.height * 0.94))
  const width = Math.min(source.width, Math.round(face.x + face.width * 1.95)) - x
  const height = Math.min(source.height, Math.round(face.y + face.height * 2.65)) - y
  if (height < face.height || (width === source.width && height === source.height)) return null
  return { x, y, width, height }
}
