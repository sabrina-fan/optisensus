'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { DeliveryPanel } from '../DeliveryPanel.tsx'
import { DraftPanel } from '../draft/DraftPanel.tsx'
import { GalleryPanel } from '../gallery/GalleryPanel.tsx'
import { PersonalAssetsPanel } from '../personal-assets/PersonalAssetsPanel.tsx'
import { PromptPanel } from '../prompts/PromptPanel.tsx'
import layout from './studio-detail.module.css'

function tools(detail: WorkbenchDetail) {
  const items = [{ title: '作品交付', panel: <DeliveryPanel detail={detail} /> }]
  if (detail.workbench === 'cy') items.push({ title: '风格图鉴', panel: <GalleryPanel detail={detail} /> })
  if (detail.workbench === 'ic')
    items.push(
      { title: '提示词库', panel: <PromptPanel detail={detail} /> },
      { title: '个人素材', panel: <PersonalAssetsPanel detail={detail} /> },
    )
  items.push({ title: '离线草稿', panel: <DraftPanel detail={detail} /> })
  return items
}

function useToolView() {
  const [view, setView] = useState<'compact' | 'all' | number>('compact')
  const area = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (view === 'compact') {
      area.current?.scrollTo(0, 0)
      opener.current?.focus()
    } else if (typeof view === 'number') {
      const target = area.current?.children[view]
      if (target instanceof HTMLElement) {
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'start' })
      }
    }
  }, [view])
  function expand(button: HTMLButtonElement, target: number | 'all') {
    opener.current = button
    setView(target)
  }
  function collapse() {
    setView('compact')
  }
  return { view, area, expand, collapse }
}

export function StudioTools({ detail }: { detail: WorkbenchDetail }) {
  const { view, area, expand, collapse } = useToolView()
  const expanded = view !== 'compact'
  const items = tools(detail)
  return (
    <section aria-label="项目工具" className={layout.tools}>
      <div className={layout.heading}>
        <h2>项目工具</h2>
        <button
          type="button"
          aria-controls="studio-panels"
          aria-expanded={expanded}
          onClick={(event) => (expanded ? collapse() : expand(event.currentTarget, 'all'))}
        >
          {expanded ? '收起工具区' : '展开工具区'}
        </button>
      </div>
      <div className={layout.shortcuts}>
        {items.map(({ title }, i) => (
          <button
            type="button"
            key={title}
            aria-pressed={view === i}
            onClick={(event) => (view === i ? collapse() : expand(event.currentTarget, i))}
          >
            {title}
          </button>
        ))}
      </div>
      <div id="studio-panels" ref={area} className={layout.panels} data-expanded={expanded}>
        {items.map(({ title, panel }, i) => (
          <div
            key={title}
            hidden={typeof view === 'number' && view !== i}
            tabIndex={-1}
            aria-label={title}
            role="group"
          >
            {expanded && (
              <button type="button" className={layout.close} onClick={collapse}>
                返回工具栏
              </button>
            )}
            {panel}
          </div>
        ))}
      </div>
    </section>
  )
}
