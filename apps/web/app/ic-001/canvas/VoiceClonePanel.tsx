import { useState, useEffect, useMemo } from 'react'
import { useWorkbenchSession } from '../../workbench/WorkbenchSessionProvider.tsx'
import { rememberChoice, lastChoice } from '../../../lib/voice-clone-orders.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { loadChoices, type Scope, type Choices, type Sample } from '../../../lib/voice-clone-client.ts'
import type { CanvasProject, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { VoiceCloneActions } from './VoiceCloneActions.tsx'
import styles from './CanvasArchive.module.css'
import ui from './VoiceClone.module.css'

type Props = { workspaceId: string; projects: readonly CanvasProjectOption[]; canvas: CanvasProject }
export default function VoiceClonePanel(props: Props) {
  const session = useWorkbenchSession()
  const accountKey = session?.user?.accountKey
  const projects = props.projects.filter((p) => p.canWrite)
  const [id, select] = useState(projects[0]?.id)
  const scope = useMemo(
    () => (accountKey && id ? { accountKey, workspaceId: props.workspaceId, projectId: id } : null),
    [accountKey, id, props.workspaceId],
  )
  if (!accountKey || session?.access !== 'active') return <p role="status">请重新核验当前账号。</p>
  if (!scope || !projects.some((p) => p.id === id)) return <p>请选择有编辑权限的项目。</p>
  return (
    <div className={ui.flow}>
      <p>仅限获准复刻的声音。样本将交给百炼处理，生成的声音可能被用于冒充他人，请勿超出许可范围使用。</p>
      <label>
        复刻项目
        <select className={styles.select} value={id} onChange={(e) => select(e.target.value)}>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <Project key={JSON.stringify(scope)} scope={scope} canvas={props.canvas} />
    </div>
  )
}

function Project({ scope, canvas }: { scope: Scope; canvas: CanvasProject }) {
  const [choices, set] = useState<Choices>()
  const [error, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const { accountKey, workspaceId, projectId } = scope
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadChoices({ accountKey, workspaceId, projectId }, signal)
      .then((value) => {
        if (!signal.aborted) set(value)
      })
      .catch(() => {
        if (!signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [accountKey, workspaceId, projectId, attempt])
  if (error)
    return (
      <>
        <p role="alert">无法核实项目、账号或档案授权。请检查权限和网络。</p>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            set(undefined)
            fail(false)
            retry(attempt + 1)
          }}
        >
          重新核验
        </button>
      </>
    )
  if (!choices) return <p role="status">正在核验项目素材与档案…</p>
  return <Sources scope={scope} canvas={canvas} choices={choices} denied={() => fail(true)} />
}

function matches(node: CanvasNode, sample: Sample) {
  const ref = asRecord(node.metadata.assetReference)
  return node.type === 'audio' && ref?.assetId === sample.assetId && ref.versionId === sample.versionId
}
type SourcesProps = { scope: Scope; canvas: CanvasProject; choices: Choices; denied: () => void }
function useSources({ scope, canvas, choices }: SourcesProps) {
  const nodes = canvas.document.nodes
  const [saved] = useState(() => lastChoice(scope, canvas.id))
  const samples = choices.samples.map((s) => ({ ...s, node: nodes.find((n) => matches(n, s)) }))
  const restored = samples.find((s) => s.assetId === saved?.assetId && s.versionId === saved.versionId)
  const preferred = restored ?? samples.find((s) => s.node) ?? samples[0]
  const [asset, select] = useState(preferred?.assetId)
  const [key, choose] = useState(
    (restored && choices.enrollment.find((p) => p.profileKey === saved?.enrollmentProfileKey))?.profileKey ??
      choices.enrollment[0]?.profileKey,
  )
  const current = samples.find((s) => s.assetId === asset)
  const version = current?.versionId
  const selection = useMemo(
    () =>
      asset && key && version
        ? { scope, source: { assetId: asset, versionId: version, enrollmentProfileKey: key } }
        : null,
    [scope, asset, key, version],
  )
  useEffect(() => {
    if (selection) rememberChoice(selection, canvas.id)
  }, [selection, canvas.id])
  return { samples, current, selection, asset, select, key, choose }
}
function Sources(props: SourcesProps) {
  const { choices, denied } = props
  const { samples, current, selection, asset, select, key, choose } = useSources(props)
  return (
    <>
      <p>
        使用项目中的 WAV 原文件，时长 10–20 秒，16 位单声道，采样率至少 16
        kHz。创建、查询和合成可能产生费用，金额待核。
      </p>
      {current ? (
        <label>
          声音样本
          <select className={styles.select} value={asset} onChange={(e) => select(e.target.value)}>
            {samples.map((s) => (
              <option key={s.assetId} value={s.assetId}>
                {s.node ? s.node.title + ' · ' : ''}
                {s.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>请先在项目素材中上传已授权的 WAV 文件。</p>
      )}
      {key ? (
        <label>
          复刻档案
          <select className={styles.select} value={key} onChange={(e) => choose(e.target.value)}>
            {choices.enrollment.map((p) => (
              <option key={p.profileKey} value={p.profileKey}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p role="status">没有已授权的百炼 CosyVoice 3.5 Plus 复刻档案，请联系管理员。</p>
      )}
      {selection && (
        <VoiceCloneActions
          key={JSON.stringify(selection)}
          selection={selection}
          profiles={choices.synthesis}
          denied={denied}
        />
      )}
    </>
  )
}
