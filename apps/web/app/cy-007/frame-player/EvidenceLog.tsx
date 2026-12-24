import type { AttachEvidence } from './positioning.ts'
import styles from './FramePlayer.module.css'

export function EvidenceLog({ records }: { records: AttachEvidence[] }) {
  return (
    <section className={styles.section} aria-label="记录与证据">
      <h2 className={styles.subtitle}>附图证据记录</h2>
      <p className={styles.hint}>
        证据类型：模拟（浏览器本地记录，不调用服务端、不生成图片、不计量）。素材版本、实际帧时间、图片、用量、观测来源和未执行依据分别展示。
      </p>
      {records.length === 0 ? (
        <p data-testid="evidence-empty">暂无附图记录</p>
      ) : (
        <ol className={styles.evidenceList} data-testid="evidence-log">
          {records.map((record, index) => (
            <li
              key={`${record.versionId}-${index}`}
              data-testid="evidence-record"
              data-version-id={record.versionId}
              data-frame-index={record.frameIndex}
            >
              <dl className={styles.meta}>
                <div>
                  <dt>素材版本</dt>
                  <dd data-testid="evidence-version">{record.materialVersion}</dd>
                </div>
                <div>
                  <dt>实际帧时间</dt>
                  <dd data-testid="evidence-frame-time">{record.actualFrameTime}</dd>
                </div>
                <div>
                  <dt>观测来源</dt>
                  <dd data-testid="evidence-observation">{record.observationSource}</dd>
                </div>
                <div>
                  <dt>图片</dt>
                  <dd data-testid="evidence-image">{record.image}</dd>
                </div>
                <div>
                  <dt>用量</dt>
                  <dd data-testid="evidence-usage">{record.usage}</dd>
                </div>
                <div>
                  <dt>结果</dt>
                  <dd data-testid="evidence-status">
                    {record.evidenceKind} · {record.status}
                  </dd>
                </div>
                <div>
                  <dt>未知项</dt>
                  <dd>{record.unknowns.join('；')}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
