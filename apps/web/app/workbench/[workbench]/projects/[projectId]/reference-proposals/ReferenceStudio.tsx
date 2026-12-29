'use client'

import { useEffectEvent, useEffect, useRef, useState } from 'react'
import type { WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import type { BundleResource } from '../../../../../../lib/bundles.ts'
import { GalleryPanel, type ReferenceTarget } from '../../../../gallery/GalleryPanel.tsx'
import { applyChoice, forgetChoice, recoverChoice } from './gallery-reference.ts'
import { ReferenceVision } from './ReferenceVision.tsx'
import { useVision, type VisionState } from './use-reference-vision.ts'
import type { ReferenceWorkspaceController } from './use-reference-workspace.ts'
import { useReferenceRequestControl } from './reference-request-control.ts'
import css from './reference.module.css'

type Props = {
  detail: WorkbenchDetail
  projectId: string
  canWrite: boolean
  state: ReferenceWorkspaceController
  base: string
  modelsBase: string
  assetsBase: string
}
type Choice = Awaited<ReturnType<typeof applyChoice>>
function withSelection(vision: VisionState, busy: boolean, clear: () => void) {
  return {
    ...vision,
    submit: async () => {
      const saved = await vision.submit()
      if (saved) clear()
      return saved
    },
    busy,
    update: (patch: Parameters<VisionState['update']>[0]) => {
      if ('reference' in patch) clear()
      vision.update(patch)
    },
    select: (id: string) => {
      clear()
      vision.select(id)
    },
  }
}

type ChoiceRecoveryInput = {
  readonly state: ReferenceWorkspaceController
  readonly vision: VisionState
  readonly scope: { actor: string; projectId: string; workspaceId: string; assetsBase: string }
  readonly scopeKey: string
  readonly ready: boolean
  readonly requestControl: ReturnType<typeof useReferenceRequestControl>
  readonly setChoice: (next: string) => void
}

function useChoiceRecovery(input: ChoiceRecoveryInput) {
  const { state, vision, scope, scopeKey, ready, requestControl, setChoice } = input
  const { actor, projectId, workspaceId, assetsBase } = scope
  const [restoredFor, setRestoredFor] = useState<string | null>(null)
  const restored = restoredFor === scopeKey
  function accept(result: Omit<Choice, 'temporary'>) {
    state.patch({ assets: result.assets, selectedAssetKey: result.key, error: null, notice: null })
    vision.update({ reference: result.key })
    setChoice('图鉴 · ' + result.title + ' · v' + result.version + '　已选作参考片')
    setRestoredFor(scopeKey)
  }
  const restore = useEffectEvent((result: Awaited<ReturnType<typeof recoverChoice>> | undefined) => {
    if (result) accept(result)
    if (result === undefined) {
      if (state.overview?.state.kind === 'no-reference') state.patch({ selectedAssetKey: '' })
      setChoice('上次的图鉴样片已不可用，请重新选择。')
    }
  })
  useEffect(() => {
    if (!ready || restored) return
    let active = true
    const token = requestControl.nextSequence()
    void recoverChoice({ workspaceId, projectId, actor, assetsBase })
      .then(
        (result) => {
          if (active && requestControl.isLatestSequence(token)) restore(result)
        },
        () => {
          if (active && requestControl.isLatestSequence(token)) restore(undefined)
        },
      )
      .finally(() => {
        if (active && requestControl.isLatestSequence(token)) setRestoredFor(scopeKey)
      })
    return () => {
      active = false
    }
  }, [actor, assetsBase, projectId, ready, requestControl, restored, scopeKey, workspaceId])
  return { restored, accept }
}

function useSelection(props: Props, vision: VisionState) {
  const { state, assetsBase, projectId, detail } = props
  const workspaceId = detail.workspace.id
  const { actor } = vision
  const scope = { actor, projectId, workspaceId, assetsBase }
  const scopeKey = JSON.stringify([actor, projectId, workspaceId, assetsBase])
  const requestControl = useReferenceRequestControl(scopeKey)
  const [choice, set] = useState('')
  const [pending, wait] = useState(false)
  const ready = props.canWrite && !!state.overview && !!actor
  const { restored, accept } = useChoiceRecovery({
    state,
    vision,
    scope,
    scopeKey,
    ready,
    requestControl,
    setChoice: set,
  })
  useEffect(() => {
    wait(false)
  }, [scopeKey])
  function clear() {
    forgetChoice(scope, vision.draft.reference)
    set('')
  }
  const study = props.canWrite
    ? withSelection(vision, vision.busy || pending || (ready && !restored), clear)
    : vision
  async function apply(item: BundleResource) {
    if (study.busy || !props.canWrite) throw new Error('当前不可更换参考片')
    const lease = requestControl.begin()
    if (!lease) throw new Error('当前不可更换参考片')
    wait(true)
    try {
      const result = await applyChoice(scope, item)
      if (!requestControl.isCurrent(lease)) throw new Error('当前范围已变更，请重新选择参考片')
      accept(result)
      if (result.temporary) set('图鉴 · ' + result.title + ' 已选用，浏览器未保存选择。')
    } finally {
      if (requestControl.isCurrent(lease)) {
        wait(false)
        requestControl.finish(lease)
      }
    }
  }
  return { study, choice, apply, pending }
}
function useGallery() {
  const [quick, mode] = useState(false)
  const modal = useRef<HTMLDialogElement>(null)
  const section = useRef<HTMLDetailsElement>(null)
  const openFromLink = useEffectEvent(open)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.has('gallery') || params.has('cyStyle')) openFromLink()
  }, [])
  function close() {
    mode(false)
    modal.current?.querySelector('video')?.pause()
    modal.current?.close()
    if (section.current) section.current.open = false
  }
  function open() {
    const root = section.current,
      dialog = modal.current
    if (!dialog || !root) return
    mode(true)
    root.open = true
    if (dialog.open) dialog.close()
    dialog.showModal()
    const picker = dialog.querySelector<HTMLDetailsElement>('details[data-testid="cy-style"]')
    if (picker) picker.open = true
    picker?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
  }
  function toggle() {
    if (!section.current?.open) close()
    else if (!modal.current?.open) modal.current?.show()
  }
  return { quick, modal, section, open, close, toggle }
}
function Library({
  gallery,
  detail,
  pending,
  target,
}: {
  gallery: ReturnType<typeof useGallery>
  detail: WorkbenchDetail
  pending: boolean
  target: ReferenceTarget
}) {
  return (
    <details
      ref={gallery.section}
      onToggle={gallery.toggle}
      className={css.gallery}
      data-testid="style-gallery-section"
    >
      <summary>风格图鉴与授权模板</summary>
      <dialog
        className={css.library}
        aria-label="风格图鉴"
        ref={gallery.modal}
        onCancel={(e) => {
          e.preventDefault()
          if (!pending) gallery.close()
        }}
      >
        <div className={css.libraryTitle}>
          <strong>风格图鉴 · {detail.projects.find((p) => p.id === target.projectId)?.name}</strong>
          <button
            type="button"
            aria-label="关闭图鉴"
            disabled={pending}
            className="os-button"
            onClick={gallery.close}
          >
            ×
          </button>
        </div>
        <GalleryPanel detail={detail} target={target} />
      </dialog>
    </details>
  )
}
export function ReferenceStudio(props: Props) {
  const { state, base, modelsBase, assetsBase, detail, projectId, canWrite } = props
  const vision = useVision(base, modelsBase, state.assets)
  const { choice, study, apply, pending } = useSelection(props, vision)
  const gallery = useGallery()
  const target = {
    projectId,
    quick: gallery.quick,
    busy: !vision.actor || study.busy || !!state.busy || state.loading || !canWrite,
    apply: async (item: BundleResource) => {
      await apply(item)
      gallery.close()
      return '已选择 ' + item.title
    },
  }
  return (
    <>
      {state.overview && (
        <ReferenceVision
          state={study}
          assets={state.assets}
          canWrite={canWrite}
          base={base}
          assetsBase={assetsBase}
          openGallery={gallery.open}
          choice={choice}
        />
      )}
      <Library gallery={gallery} detail={detail} pending={pending} target={target} />
    </>
  )
}
