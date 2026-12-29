'use client'

import styles from './DeliveryArchive.module.css'
import { shortDigest, statusLabel, type DeliveryArchiveSummaryView } from '../../lib/delivery-model.ts'

function groupByDate(
  archives: readonly DeliveryArchiveSummaryView[],
): { date: string; entries: DeliveryArchiveSummaryView[] }[] {
  const groups = new Map<string, DeliveryArchiveSummaryView[]>()
  for (const archive of archives) {
    const entries = groups.get(archive.archiveDate) ?? []
    entries.push(archive)
    groups.set(archive.archiveDate, entries)
  }
  return [...groups.entries()].map(([date, entries]) => ({ date, entries }))
}

function ArchiveRow({
  archive,
  selectedId,
  onSelect,
}: {
  archive: DeliveryArchiveSummaryView
  selectedId: string | undefined
  onSelect: (archiveId: string) => void
}) {
  return (
    <li
      className={styles.archiveItem}
      data-testid="delivery-archive-item"
      data-archive-id={archive.id}
      data-status={archive.status}
    >
      <div className={styles.archiveSummary}>
        <span className={styles.statusBadge} data-status={archive.status}>
          {statusLabel(archive.status)}
        </span>
        <span>
          {archive.uploadedCount}/{archive.itemCount} 项已上传
        </span>
        {archive.archiveKey ? <code>{archive.archiveKey}</code> : null}
        <span className={styles.archiveDigest} title={archive.manifestSha256 ?? undefined}>
          清单摘要 {shortDigest(archive.manifestSha256)}
        </span>
      </div>
      <button
        type="button"
        className="os-button os-button--secondary os-button--small"
        data-testid="delivery-archive-open"
        aria-pressed={selectedId === archive.id}
        onClick={() => onSelect(archive.id)}
      >
        {selectedId === archive.id ? '正在查看' : '查看清单与下载'}
      </button>
    </li>
  )
}

export function DeliveryArchiveList({
  archives,
  selectedId,
  onSelect,
}: {
  archives: readonly DeliveryArchiveSummaryView[]
  selectedId: string | undefined
  onSelect: (archiveId: string) => void
}) {
  if (archives.length === 0) {
    return (
      <p className={styles.empty} data-testid="delivery-archive-empty">
        当前项目还没有交付归档，可按日期创建第一份归档。
      </p>
    )
  }
  return (
    <div className={styles.archiveGroups} data-testid="delivery-archive-list">
      {groupByDate(archives).map((group) => (
        <section className={styles.archiveGroup} key={group.date} data-date={group.date}>
          <h3 className={styles.dateHeading} data-testid="delivery-date-heading">
            {group.date}
            <small>{group.entries.length} 份归档</small>
          </h3>
          <ul className={styles.archiveItems}>
            {group.entries.map((archive) => (
              <ArchiveRow key={archive.id} archive={archive} selectedId={selectedId} onSelect={onSelect} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
