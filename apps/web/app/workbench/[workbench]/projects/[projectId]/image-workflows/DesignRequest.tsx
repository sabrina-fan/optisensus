import { useState } from 'react'
import { projectImages } from '../../../../../../lib/image-workflow-client.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

type Props = { wf: ImageWorkflowController; onDraft: (input: object) => Promise<void> }
type Images = Awaited<ReturnType<typeof projectImages>>

export function DesignRequest({ wf, onDraft }: Props) {
  const [prompt, setPrompt] = useState('')
  const [systemPrompt, setSystem] = useState('')
  const [chosen, setChosen] = useState<Images>([])
  const locked = wf.state.busy !== null
  const references = chosen.map(({ assetId, versionId }) => ({ assetId, versionId }))
  return (
    <details>
      <summary>工作流助手 · 起草模板</summary>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          工作流需求
          <textarea
            value={prompt}
            maxLength={4000}
            disabled={locked}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          助手专用词
          <textarea
            value={systemPrompt}
            placeholder="留空使用默认工作流设计指令"
            maxLength={4000}
            disabled={locked}
            onChange={(e) => setSystem(e.target.value)}
          />
        </label>
        <ProjectImages wf={wf} chosen={chosen} setChosen={setChosen} />
        <button
          className={styles.smallButton}
          disabled={locked || !prompt.trim()}
          onClick={() =>
            void wf.runTask('design', () =>
              onDraft({
                prompt,
                ...(systemPrompt.trim() ? { systemPrompt } : {}),
                ...(references.length ? { references } : {}),
              }),
            )
          }
        >
          起草模板
        </button>
      </div>
    </details>
  )
}

function ProjectImages({
  wf,
  chosen,
  setChosen,
}: {
  wf: ImageWorkflowController
  chosen: Images
  setChosen: (images: Images) => void
}) {
  const [images, setImages] = useState<Images>()
  const locked = wf.state.busy !== null
  return (
    <>
      {' '}
      <button
        className={styles.smallButton}
        disabled={locked}
        onClick={() =>
          void wf.runTask('images', async () => {
            setImages(await projectImages(wf.base))
            setChosen([])
          })
        }
      >
        {images ? '刷新并清空选择' : '选择项目参考图'}
      </button>
      {images && (
        <p className={styles.panelNote}>
          {images.length
            ? '仅将勾选图片按选择顺序发送给支持视觉的文本模型，最多 8 张、合计 8 MiB。'
            : '项目中没有可用的 PNG、JPEG 或 WebP 图片。'}
        </p>
      )}
      {images?.map((image) => (
        <label key={image.assetId}>
          <input
            type="checkbox"
            checked={chosen.includes(image)}
            disabled={locked || (!chosen.includes(image) && chosen.length >= 8)}
            onChange={(e) =>
              setChosen(e.target.checked ? [...chosen, image] : chosen.filter((i) => i !== image))
            }
          />{' '}
          {image.name}
        </label>
      ))}
    </>
  )
}
