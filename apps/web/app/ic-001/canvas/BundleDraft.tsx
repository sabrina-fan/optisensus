import { useState } from 'react'
import { specOf, script } from './bundle-draft.ts'
import { bundleClient, type BundleResource } from '../../../lib/bundles.ts'
import { createScriptCopy, scriptVideoBasePath } from '../../../lib/script-video-client.ts'
import { createPopostProject, popostBasePath } from '../../../lib/popost-client.ts'

import type { CanvasProjectOption } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

async function draft(workspace: string, project: string, id: string, requestKey: string) {
  const row = await bundleClient(workspace, 'ic').detail(id)
  const name = row.title
  if (row.kind === 'ic-script') {
    if (!Array.isArray(row.payload.scripts)) {
      throw new Error('资料格式无效。')
    }
    const rows = row.payload.scripts.map(script)
    await createScriptCopy(scriptVideoBasePath(workspace, project), {
      name,
      requestKey,
      scriptsText: rows.map((r) => r.text).join('\n\n---\n\n'),
      rowSettings: rows.map((r) => r.setting),
    })
  } else if (['ic-remake', 'ic-popost', 'ic-pages'].includes(row.kind)) {
    await createPopostProject(popostBasePath(workspace, project), { name, requestKey, spec: specOf(row) })
  } else {
    throw new Error('资料格式无效。')
  }
}

type Props = {
  workspace: string
  projects: readonly CanvasProjectOption[]
  row: BundleResource
  disabled: boolean
}
function destination(kind: string) {
  if (kind === 'ic-hypit') return 'hypit'
  if (kind === 'ic-script') return 'script-video'
  if (['ic-remake', 'ic-popost', 'ic-pages'].includes(kind)) return 'popost'
  return null
}

function useDraft(workspace: string, row: BundleResource) {
  const [project, setProject] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const [request, setRequest] = useState('')
  async function create() {
    const key = request || 'bundle-' + crypto.randomUUID()
    setPending(true)
    setRequest(key)
    try {
      await draft(workspace, project, row.id, key)
      setStatus('done')
    } catch (e) {
      setStatus(e instanceof Error ? e.message : '创建未确认，请核对目标项目。')
    } finally {
      setPending(false)
    }
  }
  function choose(value: string) {
    setProject(value)
    setRequest('')
    setStatus('')
  }
  return { project, status, pending, create, choose }
}

function guidance(tool: string) {
  if (tool === 'hypit') return '仅供内部对照，进入项目后另选已授权素材。'
  if (tool === 'script-video') return '复制原文、比例和时长。拍摄提示词和成片留在原件，不自动生成。'
  return '复制场景文字、比例与时长，使用淡入淡出。原配音、素材与网页留在原件，不自动渲染。'
}

function result(status: string, title: string) {
  if (!status) return null
  return status === 'done' ? <p role="status">已创建 · {title}</p> : <p role="alert">{status}</p>
}

export function BundleDraft({ workspace, projects, row, disabled }: Props) {
  const { project, status, pending, create, choose } = useDraft(workspace, row)
  const tool = destination(row.kind)
  if (!tool) return null
  const hypit = tool === 'hypit'
  const url =
    '/workbench/ic/projects/' +
    encodeURIComponent(project) +
    '/' +
    tool +
    '?workspaceId=' +
    encodeURIComponent(workspace)
  return (
    <div>
      <p>{guidance(tool)}</p>
      <select
        className={styles.select}
        aria-label="目标项目"
        disabled={pending}
        value={project}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">选择目标项目</option>
        {projects
          .filter((p) => p.canWrite)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>{' '}
      {!hypit && status !== 'done' && (
        <button
          className={styles.button}
          disabled={!project || disabled || pending}
          type="button"
          onClick={() => void create()}
        >
          创建可编辑副本
        </button>
      )}
      {result(status, row.title)}
      {project && (hypit || status === 'done') && <a href={url}>进入编辑器</a>}
    </div>
  )
}
