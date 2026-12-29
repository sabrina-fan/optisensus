'use client'
import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { useState } from 'react'
import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { assetSelectionKey } from '../../../../../../lib/animation-model.ts'
import { animationTemplatesBasePath } from '../../../../../../lib/animation-client.ts'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { projectMedia, readMedia } from '../../../../gallery/cy-assets.ts'
import type { useAnimationWorkspace } from './use-animation-workspace.ts'
import type { useAnimationSelection } from './use-animation-selection.ts'

function palette(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value) ? value : fallback
}
async function artwork(ws: string, r: BundleResource, title: string) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器无法制作卡片')
  if (r.payload.library === 'hub' && r.payload.editable === true) {
    canvas.width = 1280
    canvas.height = 720
    const color = String(r.payload.color)
    if (!/^#[\da-f]{6}$/iu.test(color)) throw new Error('缺少排版配色')
    ctx.fillStyle = palette(r.payload.bg, '#faf7eb')
    ctx.fillRect(0, 0, 1280, 720)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 40, 720)
    ctx.fillRect(100, 174, 200, 12)
    ctx.fillStyle = palette(r.payload.ink, color)
    ctx.font = 'bold 68px sans-serif'
    ctx.fillText(title, 100, 355, 1050)
    ctx.font = '34px sans-serif'
    ctx.fillText(r.title, 100, 470, 1050)
  } else {
    const blob = await readMedia(ws, r, 'poster')
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(blob.type)) throw new Error('不支持此封面格式')
    const image = await createImageBitmap(blob)
    try {
      const scale = Math.min(1, 2048 / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    } finally {
      image.close()
    }
  }
  return new Promise<Blob>((ok, fail) =>
    canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('封面转换失败'))), 'image/png'),
  )
}
async function template(ws: string, r: BundleResource, title: string) {
  const response = await fetch(animationTemplatesBasePath(ws), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      kind: 'editing-style',
      name: r.key + ' v' + r.version + ' · ' + title.slice(0, 24) + ' · ' + crypto.randomUUID().slice(0, 8),
      snapshot: {
        format: 'optisensus.animation-template@1',
        recipe: { id: 'card-motion', version: 1 },
        effect: 'motion-bar',
        title,
        font: { family: 'Noto Sans CJK SC' },
        audio: { mode: 'silent' },
      },
    }),
  })
  if (!response.ok) throw new Error('无法新建卡片模板，请核对项目权限和标题')
  const template = asRecord((await readJsonRecord(response))?.template)
  if (typeof template?.templateId !== 'string' || template.version !== 1) throw new Error('模板版本异常')
  return { templateId: String(template.templateId), version: 1 }
}
type Props = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  state: ReturnType<typeof useAnimationWorkspace>
  selection: ReturnType<typeof useAnimationSelection>
}
export function BundleAnimation({ workspaceId, projectId, canWrite, state, selection }: Props) {
  const [title, set] = useState('')
  if (!canWrite) return <CyBundlePicker workspaceId={workspaceId} kind="cy-style" disabled />
  return (
    <CyBundlePicker
      workspaceId={workspaceId}
      kind="cy-style"
      disabled={!canWrite || !!state.busy}
      controls={
        <>
          <label>
            卡片标题{' '}
            <input
              maxLength={60}
              value={title}
              onChange={(e) => set(e.target.value)}
              placeholder="默认使用风格名"
            />
          </label>
          <small>
            使用受控卡片配方和当前输出参数。取封面或 HUB 配色创建独立快照，不执行原包代码或自动渲染。
          </small>
        </>
      }
      actions={(item) =>
        item.payload.kind === 'engine'
          ? []
          : [
              {
                label: '创建卡片快照',
                apply: async (r) => {
                  const label = title.trim() || r.title
                  if (/[<>]/u.test(label)) throw new Error('请调整标题')
                  const image = await artwork(workspaceId, r, label)
                  const { assetId, versionId } = await projectMedia(workspaceId, projectId, r, image, 'image')
                  const ref = await template(workspaceId, r, label)
                  await state.refresh()
                  if (
                    !(await state.create({
                      asset: { assetId, versionId },
                      template: ref,
                      output: selection.output,
                    }))
                  )
                    throw new Error('快照创建失败，请查看面板提示')
                  selection.setTemplateId(ref.templateId)
                  selection.setAssetKey(assetSelectionKey(assetId, versionId))
                  return '已保存 ' + r.key + ' v' + r.version + ' 的独立卡片快照'
                },
              },
            ]
      }
    />
  )
}
