import { useEffect, useMemo, useState } from 'react'
import { jmPresetClient } from '../../../../../../lib/jm-preset-requests.ts'
import type { BundleSummary } from '../../../../../../lib/bundles.ts'
import { directory, imageURL, groups } from './jm-presets.ts'
import { ToolButton } from './StudioTool.tsx'
import { useLatestRequest } from './use-latest-request.ts'
import css from './looks.module.css'

function Sample({ src }: { src: string }) {
  const [failed, fail] = useState(false)
  return failed ? null : <img src={src} alt="" onError={() => fail(true)} />
}

export function StudioLooks({
  workspaceId,
  projectId,
  tour,
}: {
  workspaceId: string
  projectId: string
  tour: boolean
}) {
  const client = useMemo(() => jmPresetClient(workspaceId, projectId), [workspaceId, projectId])
  const [rows, setRows] = useState<BundleSummary[]>([])
  const requests = useLatestRequest()
  useEffect(() => {
    const ticket = requests.begin()
    void client
      .run((batch) => batch.list())
      .then(({ items }) => {
        if (requests.isCurrent(ticket)) setRows(items.filter((row) => row.visibility === 'shared'))
      })
      .catch(() => {
        if (requests.isCurrent(ticket)) setRows([])
      })
    return () => {
      requests.invalidate()
    }
  }, [client, requests])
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
