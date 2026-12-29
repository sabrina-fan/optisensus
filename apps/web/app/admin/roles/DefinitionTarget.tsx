'use client'
import styles from './roles.module.css'
import { useState } from 'react'
import { workflowBasePath } from '../../../lib/workflow-client.ts'
import { PublishedWorkflows } from '../../workbench/PublishedWorkflows.tsx'
export function DefinitionTarget({ space, workbench }: { space: string; workbench: string }) {
  const [project, setProject] = useState('')
  const base = workflowBasePath(space, workbench, project)
  return (
    <>
      <p>输入本台项目编号维护工作流定义。平台权限不包含项目内容或运行记录。</p>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const value = data.get('project')
          if (typeof value === 'string') setProject(value.trim())
        }}
      >
        <label>
          项目编号
          <input required name="project" pattern="[a-zA-Z0-9_\-]{1,128}" onChange={() => setProject('')} />
        </label>
        <button className="os-button os-button--secondary">维护工作流</button>
      </form>
      {project && <PublishedWorkflows key={base} base={base} configure />}
    </>
  )
}
