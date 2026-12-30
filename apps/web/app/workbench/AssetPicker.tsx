'use client'
import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { preview } from '../../lib/business-api/shared.ts'
import { accountKey, type PickerTarget, type PickedAsset } from '../../lib/asset-picker.ts'
import { useWorkbenchSession } from './WorkbenchSessionProvider.tsx'
import { showPicker } from './AssetPickerDialog.ts'

type Props = Omit<PickerTarget, 'account'> & { disabled: boolean; onPick: (asset: PickedAsset) => void }

export function AssetPicker({ workspaceId, workbench, projectId, canWrite, disabled, onPick }: Props) {
  const session = useWorkbenchSession()
  const account = session?.user?.accountKey
  const close = useRef<(() => void) | undefined>(undefined)
  const current = useRef(onPick)
  useLayoutEffect(() => {
    current.current = onPick
  })
  const enabled = !!account && session?.access === 'active' && canWrite && !disabled && !!projectId
  useLayoutEffect(() => () => close.current?.(), [account, workspaceId, workbench, projectId, enabled])
  function open(host: HTMLElement) {
    if (!enabled || !account) return
    close.current?.()
    close.current = showPicker({
      host,
      target: { workspaceId, workbench, projectId, canWrite, account },

      apply: (asset) => current.current(asset),
    })
  }
  return (
    <button
      type="button"
      disabled={!enabled}
      className="os-button"
      onClick={(event) => open(event.currentTarget.parentElement!)}
    >
      从素材库选用
    </button>
  )
}

type MediaProps = {
  workspaceId: string
  projectId: string
  workbench: 'ic' | 'jm'
  assetId: string
  version: string
  kind: 'audio' | 'image' | 'video'
  name: string
}
export function ProjectMedia(props: MediaProps) {
  const session = useWorkbenchSession()
  const account = session?.user?.accountKey
  if (!account || session?.access !== 'active') return null
  return <GrantedMedia key={JSON.stringify([account, props])} {...props} account={account} />
}
function GrantedMedia({
  workspaceId,
  projectId,
  workbench,
  assetId,
  version,
  kind,
  name,
  account,
}: MediaProps & { account: string }) {
  const [url, set] = useState<string>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const base = preview.previewBasePath(workspaceId, workbench, projectId)
    async function load() {
      if ((await accountKey(signal)) !== account || signal.aborted) return
      const src = await preview.requestEditorAssetReadUrl(base, assetId, version)
      if ((await accountKey(signal)) === account && !signal.aborted) set(src)
    }
    void load().catch(() => {
      if (!signal.aborted) set('')
    })
    return () => controller.abort()
  }, [account, workspaceId, workbench, projectId, assetId, version, attempt])
  if (url === undefined) return <span>正在核对版本…</span>
  if (!url)
    return (
      <button
        type="button"
        onClick={() => {
          set(undefined)
          retry((x) => x + 1)
        }}
      >
        预览不可用，重试
      </button>
    )
  const attrs = { className: 'os-picker-media', src: url, onError: () => set(''), 'aria-label': name }
  if (kind === 'image') return <img {...attrs} alt={name} draggable={false} />
  if (kind === 'audio') return <audio {...attrs} controls />
  return <video {...attrs} playsInline controls preload="metadata" />
}
