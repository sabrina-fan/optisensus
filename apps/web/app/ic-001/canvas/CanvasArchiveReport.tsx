import type {
  CanvasArchiveDamagedMember,
  CanvasArchiveDigestMismatch,
  CanvasArchiveFinding,
  CanvasArchiveMissingMedia,
  CanvasArchiveReport,
} from '../../../lib/canvas-archive-types.ts'
import { formatOf } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

function missingKey(item: CanvasArchiveMissingMedia): string {
  return item.expectedPath ?? item.storageKey ?? 'missing'
}

function missingPath(item: CanvasArchiveMissingMedia): string {
  return item.expectedPath ?? item.storageKey ?? '未知路径'
}

function suffix(value: string | undefined): string {
  return value ? ` · ${value}` : ''
}

function MissingMediaRow({ item }: { item: CanvasArchiveMissingMedia }) {
  return (
    <li
      data-testid="report-missing-item"
      data-storage-key={item.storageKey ?? ''}
      data-reason={item.reason ?? ''}
      data-expected-path={item.expectedPath ?? ''}
    >
      <code>{missingPath(item)}</code>
      {' · '}
      {item.reason ?? 'unknown'}
      {suffix(item.field)}
      {suffix(item.storageKey)}
    </li>
  )
}

function MissingMediaList({ items }: { items: CanvasArchiveMissingMedia[] }) {
  if (items.length === 0) return null
  return (
    <section className={styles.reportSection}>
      <h4>缺失媒体（{items.length}）</h4>
      <ul className={styles.reportList}>
        {items.map((item, index) => (
          <MissingMediaRow key={`${missingKey(item)}-${index}`} item={item} />
        ))}
      </ul>
    </section>
  )
}

function DigestMismatchList({ items }: { items: CanvasArchiveDigestMismatch[] }) {
  if (items.length === 0) return null
  return (
    <section className={styles.reportSection}>
      <h4>摘要不一致（{items.length}）</h4>
      <ul className={styles.reportList}>
        {items.map((item, index) => (
          <li key={`${item.path ?? 'digest'}-${index}`} data-testid="report-digest-item">
            <code>{item.path ?? '未知成员'}</code>
            {' · 期望 '}
            <code>{item.expected ?? '—'}</code>
            {' · 实际 '}
            <code>{item.actual ?? '—'}</code>
            {item.location ? ` · ${item.location}` : ''}
          </li>
        ))}
      </ul>
    </section>
  )
}

function DamagedMemberList({ items }: { items: CanvasArchiveDamagedMember[] }) {
  if (items.length === 0) return null
  return (
    <section className={styles.reportSection}>
      <h4>损坏成员（{items.length}）</h4>
      <ul className={styles.reportList}>
        {items.map((item, index) => (
          <li key={`${item.path ?? 'damaged'}-${index}`} data-testid="report-damaged-item">
            <code>{item.path ?? '未知成员'}</code>
            {item.code ? ` · ${item.code}` : ''}
            {item.message ? ` · ${item.message}` : ''}
          </li>
        ))}
      </ul>
    </section>
  )
}

function FindingList({ items }: { items: CanvasArchiveFinding[] }) {
  if (items.length === 0) return null
  return (
    <section className={styles.reportSection}>
      <h4>校验发现（{items.length}）</h4>
      <ul className={styles.reportList}>
        {items.map((finding, index) => (
          <li
            key={`${finding.code}-${index}`}
            data-testid="report-finding"
            data-code={finding.code}
            data-severity={finding.severity ?? ''}
          >
            <strong>{finding.code}</strong> · {finding.message}
            {finding.location ? `（${finding.location}）` : ''}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReportPanel({
  report,
  message,
  fileName,
}: {
  report: CanvasArchiveReport
  message: string
  fileName: string | undefined
}) {
  const missingMedia = report.missingMedia ?? []
  const digestMismatches = report.digestMismatches ?? []
  const damagedMembers = report.damagedMembers ?? []
  const findings = report.findings ?? []
  const projects = report.projects ?? []
  return (
    <div className={styles.report} data-testid="archive-report" data-ready={String(report.ready ?? false)}>
      <div className={styles.reportHeader}>
        <h3>归档校验报告 · 未通过</h3>
        <span className={styles.badgeError}>{message}</span>
      </div>
      <p className={styles.reportMeta}>
        文件：{report.archive?.fileName ?? fileName ?? '—'} · 格式：{formatOf(report)} · 项目：
        {projects.length}
      </p>
      <MissingMediaList items={missingMedia} />
      <DigestMismatchList items={digestMismatches} />
      <DamagedMemberList items={damagedMembers} />
      <FindingList items={findings} />
    </div>
  )
}

export function SuccessReportPanel({ report }: { report: CanvasArchiveReport }) {
  const projects = report.projects ?? []
  const missingMedia = report.missingMedia ?? []
  const digestMismatches = report.digestMismatches ?? []
  return (
    <div className={styles.reportSuccess} data-testid="archive-report-success" data-ready="true">
      <h3>归档报告通过</h3>
      <p className={styles.reportMeta}>
        格式：{formatOf(report)} · 项目：{projects.length} · 缺失媒体：{missingMedia.length} · 摘要不一致：
        {digestMismatches.length}
      </p>
      {report.archive?.sha256 ? (
        <p className={styles.reportMeta}>
          归档 sha256：<code>{report.archive.sha256}</code>
        </p>
      ) : null}
    </div>
  )
}
