import { useIcGenerationPrompt } from '../../../lib/use-ic-generation-prompt.ts'
import { editTarget } from '../../../lib/image-creation-edit.ts'
import { useEffect, useState } from 'react'
import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { fetchImageCapabilities } from '../../../lib/image-creation-capabilities.ts'
import { imageGenerationProfiles, IMAGE_ASPECT_RATIOS } from '../../../lib/image-creation-model.ts'
import { textOf } from '../../../lib/image-creation-parse.ts'
import { ImageCreationMask, ImageEditPreview } from '../../../lib/image-creation-mask.tsx'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { beginEdit, editTask, imageSource, resumeEdit } from './canvas-mask-task.ts'
import { CanvasAngle } from './CanvasAngle.tsx'
import styles from './CanvasArchive.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject
  projects: readonly CanvasProjectOption[]
  disabled: boolean
  onSaved: () => void | Promise<void>
}

type Controls = Props & { node: CanvasNode; run: (action: () => Promise<void>) => Promise<void> }
function useEditOptions({ node, workspaceId, projects }: Controls) {
  const [profiles, setProfiles] = useState<ModelCapability[]>([])
  const [error, setError] = useState('')
  const [profileKey, setProfile] = useState('')
  const [projectId, setProject] = useState('')
  const meta = node.metadata
  const [aspectRatio, setRatio] = useState(dimensions(meta).ratio)
  useEffect(() => {
    let active = true
    void fetchImageCapabilities(workspaceId).then((result) => {
      if (!active) return
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      setProfiles(
        imageGenerationProfiles(result.value).filter(
          (p) => p.available && (!meta.model || p.modelId === meta.model),
        ),
      )
    })
    return () => {
      active = false
    }
  }, [workspaceId, meta.model])
  const profile = profiles.find((p) => p.profileKey === profileKey)
  const source = imageSource(node)
  const writable = projects.filter((p) => p.canWrite)
  const target =
    aspectRatio && profile && source && writable.some((p) => p.id === projectId)
      ? editTarget({
          ...source,
          workspaceId,
          projectId,
          profileKey,
          modelId: profile.modelId,
          configVersion: profile.configVersion,
          aspectRatio,
          ...(textOf(meta.quality) ? { quality: String(meta.quality) } : {}),
          ...dimensions(meta).output,
        })
      : null

  return {
    projectId,
    setProject,
    writable,
    profileKey,
    setProfile,
    profiles,
    aspectRatio,
    setRatio,
    error,
    target,
  }
}
function EditControls(props: Controls) {
  const options = useEditOptions(props)
  const system = useIcGenerationPrompt(props.workspaceId, 'image')
  const { target } = options
  const { canvas, node, disabled, run } = props
  return (
    <>
      <EditOptions options={options} />
      {system.error ? <p role="alert">{system.error}</p> : null}
      {target && system.value !== undefined ? (
        <div key={JSON.stringify(target)} className={styles.fieldGroup}>
          <p className={styles.hint}>
            原图版本 {target.versionId} · 改视角仅引用原图 · 生成 1 张 · 使用工作空间预算
          </p>
          <ImageCreationMask
            system={system.value}
            target={target}
            disabled={disabled}
            onConfirm={(edit) =>
              run(() =>
                beginEdit(canvas, node, target, { ...edit, title: edit.prompt.trim().slice(0, 32) }, system),
              )
            }
          />
          <CanvasAngle
            system={system.value}
            target={target}
            submit={(prompt, title) =>
              void run(() => beginEdit(canvas, node, target, { prompt, title }, system)).catch(
                () => undefined,
              )
            }
          />
        </div>
      ) : null}
    </>
  )
}
function EditOptions({ options }: { options: ReturnType<typeof useEditOptions> }) {
  const { projectId, setProject, writable, profileKey, setProfile, profiles, aspectRatio, setRatio, error } =
    options
  return (
    <>
      <div className={styles.inlineControls}>
        <label>
          图片项目{' '}
          <select className={styles.select} value={projectId} onChange={(e) => setProject(e.target.value)}>
            <option value="">选择原图项目</option>
            {writable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          编辑模型{' '}
          <select className={styles.select} value={profileKey} onChange={(e) => setProfile(e.target.value)}>
            <option value="">选择授权模型</option>
            {profiles.map((p) => (
              <option key={p.profileKey} value={p.profileKey}>
                {p.displayName} · {p.modelId} v{p.configVersion}
              </option>
            ))}
          </select>
        </label>
        <label>
          成图比例{' '}
          <select className={styles.select} value={aspectRatio} onChange={(e) => setRatio(e.target.value)}>
            <option value="">请选择成图比例</option>
            {IMAGE_ASPECT_RATIOS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}

function resultSource(
  workspaceId: string,
  projectId: string,
  source: NonNullable<ReturnType<typeof imageSource>>,
) {
  return { ...source, workspaceId, projectId }
}
function EditHistory({
  workspaceId,
  node,
  projects,
  recover,
}: {
  workspaceId: string
  node: CanvasNode
  projects: Props['projects']
  recover: () => void
}) {
  const task = editTask(node)
  if (!task) return null
  const source = imageSource(node)
  const meta = node.metadata
  const result = source ? resultSource(workspaceId, task.projectId, source) : null
  return (
    <div className={styles.status}>
      <strong>{node.title}</strong> ·{' '}
      {source ? '已回写 ' + source.versionId : textOf(meta.errorDetails) || '待确认'}
      <p>{task.snapshot.prompt}</p>
      {result ? (
        <ImageEditPreview source={result} />
      ) : (
        <button
          className={styles.button}
          type="button"
          disabled={!projects.some((p) => p.id === task.projectId && p.canWrite)}
          onClick={recover}
        >
          {meta.status === 'error'
            ? '确认重新生成（使用新预算）'
            : meta.generationInvocationId
              ? '查询原单并回写'
              : '按原幂等键恢复'}
        </button>
      )}
    </div>
  )
}

function useEditAction(props: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const disabled = props.disabled || busy
  async function run(action: () => Promise<void>) {
    if (disabled) return
    setBusy(true)
    setError('')
    try {
      await action()
      await props.onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : '图片编辑失败，请刷新核对原单')
      throw e
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, error, disabled }
}

export function CanvasMaskPanel(props: Props) {
  const { canvas, workspaceId, projects } = props
  const [id, setId] = useState('')
  const nodes = canvas.document.nodes.filter((n) => imageSource(n))
  const selected = nodes.find((n) => n.id === id)
  const { run, busy, error, disabled } = useEditAction(props)
  if (!nodes.length) return null
  return (
    <fieldset className={styles.subPanel} disabled={disabled} data-testid="canvas-image-edit">
      <h3>局部重绘与改视角</h3>
      <label>
        图片节点{' '}
        <select className={styles.select} value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">选择已授权图片</option>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title} · {n.id}
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <EditControls
          {...props}
          key={JSON.stringify([workspaceId, canvas.id, id])}
          node={selected}
          run={run}
          disabled={disabled}
        />
      ) : null}
      {busy ? <p role="status">正在处理图片任务…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {canvas.document.nodes.map((node) => {
        const request = editTask(node)
        if (!request) return null
        return (
          <EditHistory
            workspaceId={workspaceId}
            key={node.id}
            node={node}
            projects={projects}
            recover={() =>
              void run(() => resumeEdit(workspaceId, canvas, node, request)).catch(() => undefined)
            }
          />
        )
      })}
    </fieldset>
  )
}

function dimensions(meta: CanvasNode['metadata']) {
  const size = textOf(meta.size) ?? ''
  const pixels = pixelDimensions(size)
  if (pixels) return pixels
  const ratio = textOf(meta.aspectRatio) ?? (size.includes(':') ? size : '1:1')
  const resolution = textOf(meta.resolution) ?? (size.includes(':') ? '' : size)
  return { ratio, output: resolution ? { resolution } : {} }
}

function pixelDimensions(size: string) {
  const pixels = /^([1-9]\d{0,3})x([1-9]\d{0,3})$/u.exec(size)
  if (!pixels) return undefined
  const width = Number(pixels[1])
  const height = Number(pixels[2])
  const matched = IMAGE_ASPECT_RATIOS.find((item) => {
    const [w, h] = item.value.split(':').map(Number)
    return width * Number(h) === height * Number(w)
  })
  return { ratio: matched?.value ?? '', output: { resolution: Math.min(width, height) + 'p' } }
}
