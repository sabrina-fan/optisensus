'use client'

import { useState, type ReactNode } from 'react'
import type { WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { DeliveryPanel } from '../../../../DeliveryPanel.tsx'
import { DraftPanel } from '../../../../draft/DraftPanel.tsx'

function NarrationPanel({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false)
  return (
    <details
      className="os-card workbench-card"
      data-testid={testId}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true)
      }}
    >
      <summary>{label}</summary>
      {opened && children}
    </details>
  )
}

export function NarrationPanels({ detail }: { detail: WorkbenchDetail }) {
  return (
    <>
      <NarrationPanel testId="narration-delivery-section" label="作品交付归档">
        <DeliveryPanel detail={detail} />
      </NarrationPanel>
      <NarrationPanel testId="narration-drafts-section" label="离线草稿与恢复">
        <DraftPanel detail={detail} />
      </NarrationPanel>
    </>
  )
}
