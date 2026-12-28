import { createSampler, type Appearance } from './crowd-style.ts'
import { OBJECT_PALETTE, type DirectorProject, type Vec3 } from './model.ts'
import { itemKey } from './object-actions.ts'
import { mutateProject } from './project.ts'

export const layouts = { grid: '矩形', circle: '圆形', arc: '弧形', queue: '队列' }
export type Layout = keyof typeof layouts
export type LayoutOptions = { layout: Layout; rows: number; columns: number; count: number; spacing: number }
const rounded = (n: number) => Math.round(n * 10000) / 10000

function layoutSize(options: LayoutOptions) {
  const { layout, rows, columns, count, spacing } = options
  if (!Object.hasOwn(layouts, layout)) throw new Error('请选择排列方式')
  if (!Number.isFinite(spacing) || spacing < 0.1 || spacing > 10) throw new Error('间距须在 0.1 至 10 之间')
  if (layout === 'grid') {
    if (![rows, columns].every((n) => Number.isInteger(n) && n >= 1 && n <= 12))
      throw new Error('行数和列数须为 1 至 12 的整数')
    return rows * columns
  }
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('人数须为正整数')
  return count
}

// 圆与半圆使用相邻成员的直线距离，保持四种布局的间距含义一致。
function offset(options: LayoutOptions, i: number): [number, number] {
  const { layout, spacing, columns, rows, count } = options
  if (layout === 'grid')
    return [
      ((i % columns) - (columns - 1) / 2) * spacing,
      (Math.floor(i / columns) - (rows - 1) / 2) * spacing,
    ]
  if (layout === 'queue' || count === 1) return [0, (i - (count - 1) / 2) * spacing]
  const arc = layout === 'arc'
  const step = arc ? Math.PI / (count - 1) : (Math.PI * 2) / count
  const angle = i * step - (arc ? Math.PI / 2 : 0)
  const radius = spacing / (2 * Math.sin(step / 2))
  return [radius * Math.sin(angle), -radius * Math.cos(angle)]
}

export function crowdPositions(project: DirectorProject, options: LayoutOptions): Vec3[] {
  const count = layoutSize(options)
  const remaining = 128 - project.objects.length
  if (count > remaining) throw new Error('场景最多 128 个对象，还可添加 ' + remaining + ' 人')
  const actors = new Set(project.assets.filter((a) => a.kind === 'character').map((a) => a.id))
  const depths = project.objects.filter((o) => actors.has(o.assetId)).map((o) => o.transform.position[2])
  const z = (depths.length ? Math.max(...depths) : 0) + 2 * options.spacing
  return Array.from({ length: count }, (_, i) => {
    const [dx, dz] = offset(options, i)
    return [rounded(dx), project.scene.groundHeight, rounded(z + dz)]
  })
}

export function addCrowd(project: DirectorProject, options: LayoutOptions, style: Appearance) {
  const positions = crowdPositions(project, options)
  const groupId = crypto.randomUUID()
  const selection: string[] = []
  const next = mutateProject(project, (draft) => {
    const sample = createSampler(style)
    const start = draft.objects.length
    positions.forEach((position, i) => {
      const { asset, height } = sample(draft)
      const member = {
        id: 'crowd_' + groupId + '_' + i,
        groupId,
        name: '群众 ' + (start + i + 1),
        assetId: asset.id,
        visible: true,
        color: OBJECT_PALETTE[(start + i) % OBJECT_PALETTE.length]!,
        transform: { position, rotation: [0, 0, 0] as Vec3, scale: [height, height, height] as Vec3 },
      }
      draft.objects.push(member)
      selection.push(itemKey(member))
    })
  })
  return { project: next, selection }
}
