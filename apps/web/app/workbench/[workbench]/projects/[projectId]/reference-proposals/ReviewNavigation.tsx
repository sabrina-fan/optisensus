'use client'

import { useState } from 'react'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import entry from '../../../../cy-start/entry.module.css'

type Props = {
  workspaceId: string
  projectId: string
  current: 'edit-approvals' | 'reference-proposals'
}

export function ReviewNavigation(props: Props) {
  const [revisionsHref, setRevisionsHref] = useState<string>()
  return (
    <>
      <button type="button" popoverTarget="cy-review-tools">
        项目导航 ⌄
      </button>
      <div
        className={entry.menu}
        id="cy-review-tools"
        popover="auto"
        onBeforeToggle={(event) => {
          if (props.current !== 'edit-approvals' || event.newState !== 'open') return
          // 默认流程不写入地址栏。打开菜单时复用当前作品的改片链接，不另选流程。
          const project = event.currentTarget.closest('section')
          setRevisionsHref(
            project?.querySelector('#cy-selected-revisions')?.getAttribute('href') ?? undefined,
          )
        }}
      >
        <CyProjectNav {...props} revisionsHref={revisionsHref} />
      </div>
    </>
  )
}
