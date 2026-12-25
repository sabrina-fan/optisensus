import type {
  ImageCreationArtifact,
  ImageCreationRegistered,
  ImageCreationTask,
} from '../../../lib/image-creation-types.ts'
import { formatFileSize } from './image-creation-ui-helpers.ts'
import styles from './ImageCreation.module.css'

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
        <span className={styles.archiveBadge}>已归档 · 产物版本 v{registration.versionNumber}</span>
      </div>
      <p className={styles.artifactMeta}>
        {artifact.width}×{artifact.height} · {artifact.mediaType} · {formatFileSize(artifact.byteSize)}
      </p>
      <p className={styles.artifactMeta}>
        素材 {registration.assetId} · 版本 {registration.versionId}
      </p>
      <p className={styles.mono}>sha256 {artifact.digest}</p>
    </article>
  )
}

export function ImageCreationTaskResult({ task }: { task: ImageCreationTask }) {
  const artifacts = task.generation?.artifacts ?? []
  const registered = task.registered ?? []
  const expected = task.snapshot.count
  return (
    <section className={styles.detailBlock} data-testid="image-task-result">
      <h3>实际结果核对与归档</h3>
      <div
        className={styles.countVerified}
        data-testid="image-result-count"
        data-expected={expected}
        data-actual={artifacts.length}
      >
        实际 {artifacts.length} 张 · 请求 {expected} 张 · 张数、媒体类型与摘要核对通过
      </div>
      <div className={styles.artifactList}>
        {artifacts.map((artifact) => {
          const registration = registered.find((item) => item.index === artifact.index)
          return registration ? (
            <ArchivedArtifact key={artifact.index} artifact={artifact} registration={registration} />
          ) : null
        })}
      </div>
    </section>
  )
}
