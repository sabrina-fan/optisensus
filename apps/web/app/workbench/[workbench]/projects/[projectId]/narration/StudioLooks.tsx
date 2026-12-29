import { useEffect, useMemo, useState } from 'react'
import { bundleClient, type BundleSummary } from '../../../../../../lib/bundles.ts'
import { directory, imageURL, groups } from './jm-presets.ts'
import { ToolButton } from './StudioTool.tsx'
import css from './looks.module.css'

function Sample({ src }: { src: string }) {
  const [failed, fail] = useState(false)
  return failed ? null : <img src={src} alt="" onError={() => fail(true)} />
}

export function StudioLooks({ workspaceId, tour }: { workspaceId: string; tour: boolean }) {
  const client = useMemo(() => bundleClient(workspaceId, 'jm'), [workspaceId])
  const [rows, setRows] = useState<BundleSummary[]>([])
  useEffect(() => {
    let live = true
    void client
      .list()
      .then(({ items }) => {
        if (live) setRows(items.filter((row) => row.visibility === 'shared'))
      })
      .catch(() => {
        if (live) setRows([])
      })
    return () => {
      live = false
    }
  }, [client])
  return (
    <section aria-label="画面素材" className={css.looks}>
      <div className={css.links}>
        <ToolButton tool="presets">选预设</ToolButton>
        <ToolButton tool="references" />
      </div>
      <div className={css.samples}>
        {([tour ? 'jm-tour' : 'jm-scene', 'jm-wardrobe'] as const).map((group) => {
          const row = directory(rows, group)[0]
          return (
            <ToolButton key={group} tool="presets" group={group}>
              {row && <Sample key={row.id} src={imageURL(client, row)} />}
              <span>{groups[group]}图库</span>
            </ToolButton>
          )
        })}
      </div>
    </section>
  )
}
