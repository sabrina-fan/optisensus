import { DubFields, DubUpload, type useDubOptions } from '../../../../../ic-015/remake/DubFields.tsx'
import { defaultDub } from '../../../../../../lib/ic-dub.ts'
import type { PopostSpec } from '../../../../../../lib/popost-types.ts'
import type { PopostWorkspaceController } from './use-popost-workspace.ts'
import styles from './popost.module.css'

export type EditorProps = {
  controller: PopostWorkspaceController
  scope: { workspaceId: string; projectId: string }
  options: ReturnType<typeof useDubOptions>
  dubDraft: Parameters<typeof useDubOptions>[1]
  onBusy: (v: boolean) => void
}

type DubProps = EditorProps & { disabled: boolean; badReference: boolean }
function ReferenceFields({
  controller,
  scope,
  onBusy,
  disabled,
  badReference,
  dub,
}: DubProps & { dub: NonNullable<PopostSpec['dub']> }) {
  return (
    <>
      <div className={styles.fieldGrid}>
        <label className={styles.field}>
          参考片版本 ID
          <input
            value={dub.sourceVersionId}
            disabled={disabled}
            onChange={(e) => controller.actions.updateDub({ ...dub, sourceVersionId: e.target.value.trim() })}
          />
        </label>
        <DubUpload
          scope={scope}
          reference
          label="上传参考片"
          onBusy={onBusy}
          disabled={disabled}
          onChange={(id) => controller.actions.updateDub({ ...dub, sourceVersionId: id })}
        />
      </div>
      {badReference && <p className={styles.errorLine}>请上传与分镜总时长一致的参考片，或填写素材版本。</p>}
    </>
  )
}

export function VideoDub(props: DubProps) {
  const { controller, scope, options, dubDraft, onBusy, disabled } = props
  const spec = controller.state.draft.spec
  const dub = spec.dub
  return (
    <div data-testid="popost-dub" className={styles.dub}>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          checked={!!dub}
          disabled={disabled}
          onChange={(e) =>
            controller.actions.updateDub(
              e.target.checked ? { ...defaultDub(), volume: 100, sourceVersionId: '' } : undefined,
            )
          }
        />
        按参考片换配音
      </label>
      {dub && dubDraft && (
        <>
          <ReferenceFields {...props} dub={dub} />
          <DubFields
            options={options}
            draft={dubDraft}
            disabled={disabled}
            hasAudio
            onChange={(p) => {
              if (p.voice) controller.actions.updateVoice(p.voice)
              else controller.actions.updateDub({ ...dub, ...p.dub, volume: p.volume ?? dub.volume })
            }}
          />
          <div className={styles.fieldGrid}>
            {spec.scenes.map((scene, index) => (
              <DubUpload
                key={index}
                scope={scope}
                label={
                  '第 ' + (index + 1) + ' 镜实录' + (scene.audioVersionId ? ' · ' + scene.audioVersionId : '')
                }
                onBusy={onBusy}
                disabled={disabled}
                onChange={(id) => controller.actions.updateScene(index, { audioVersionId: id })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
