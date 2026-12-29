import { editTarget } from '../../../lib/image-creation-edit.ts'
import { ImageCreationMask, ImageEditPreview } from '../../../lib/image-creation-mask.tsx'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import type {
  ImageCreationArtifact,
  ImageCreationRegistered,
  ImageCreationTask,
} from '../../../lib/image-creation-types.ts'
import { formatFileSize } from './image-creation-ui-helpers.ts'
import styles from './ImageCreationTasks.module.css'

function ArchivedArtifact({
  artifact,
  registration,
}: {
  artifact: ImageCreationArtifact
  registration: ImageCreationRegistered
}) {
  return (
    <article
      className={styles.artifactCard}
      data-testid="image-archived-artifact"
      data-index={artifact.index}
      data-asset-id={registration.assetId}
      data-asset-name={registration.assetName}
      data-version-id={registration.versionId}
      data-media-type={artifact.mediaType}
      data-digest={artifact.digest}
      data-byte-size={artifact.byteSize}
    >
      <div className={styles.artifactHeader}>
        <strong>{registration.assetName}</strong>
        <span className={styles.archiveBadge}>已归档 · v{registration.versionNumber}</span>
      </div>
      <p className={styles.artifactMeta}>
        {artifact.width}×{artifact.height} · {artifact.mediaType} · {formatFileSize(artifact.byteSize)}
      </p>
      <details className={styles.archive}>
        <summary>归档信息</summary>
        <p className={styles.artifactMeta}>
          素材 {registration.assetId} · 版本 {registration.versionId}
        </p>
        <p className={styles.mono}>sha256 {artifact.digest}</p>
      </details>
    </article>
  )
}

function editDisabled(controller: ImageCreationController) {
  if (!controller.canWrite || controller.busy || !controller.hydrated) return true
  return controller.system.value === undefined
}

export function ImageCreationTaskResult({
  task,
  controller,
}: {
  task: ImageCreationTask
  controller: ImageCreationController
}) {
  const artifacts = task.generation?.artifacts ?? []
  const registered = task.registered ?? []
  const expected = task.snapshot.count
  return (
    <section className={styles.detailBlock} data-testid="image-task-result">
      <div
        className={styles.countVerified}
        data-testid="image-result-count"
        data-expected={expected}
        data-actual={artifacts.length}
      >
        实际 {artifacts.length} 张 · 请求 {expected} 张 · 已核验
      </div>
      <div className={styles.artifactList}>
        {artifacts.map((artifact) => {
          const registration = registered.find((item) => item.index === artifact.index)
          if (!registration) return null
          const target = editTarget({
            workspaceId: controller.workspaceId,
            projectId: controller.projectId,
            assetId: registration.assetId,
            versionId: registration.versionId,
            profileKey: task.snapshot.profileKey,
            modelId: task.invocation?.modelId ?? '',
            configVersion: task.invocation?.configVersion ?? 0,
            aspectRatio: task.snapshot.aspectRatio,
            ...(typeof task.invocation?.parameters.quality === 'string'
              ? { quality: task.invocation.parameters.quality }
              : {}),
          })
          return (
            <div className={styles.work} key={JSON.stringify(target)}>
              <ArchivedArtifact key={artifact.index} artifact={artifact} registration={registration} />
              <ImageEditPreview source={target} />
              <ImageCreationMask
                system={controller.system.value}
                target={target}
                disabled={editDisabled(controller)}
                onConfirm={(edit) => controller.handleEdit(target, edit)}
              />
            </div>
          )
        })}
      </div>
    </section>
  )
}
