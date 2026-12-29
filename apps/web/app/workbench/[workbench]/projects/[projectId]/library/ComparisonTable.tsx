import { changeLabel, formatBytes, ignoredLabel } from '../../../../../../lib/library-format.ts'
import type {
  ComparisonFile as ComparisonFileView,
  LibraryComparison,
  LibraryOption,
} from '../../../../../../lib/library-types.ts'
import styles from './library.module.css'

function countClass(change: string): string {
  if (change === 'added') return styles.countAdded!
  if (change === 'changed') return styles.countChanged!
  if (change === 'removed') return styles.countRemoved!
  return ''
}

function ComparisonSummary({ comparison }: { comparison: LibraryComparison }) {
  const counts = comparison.counts
  return (
    <div className={styles.summary} data-testid="compare-summary">
      <span className={`${styles.count} ${countClass('added')}`} data-testid="compare-count-added">
        新增 {counts.added}
      </span>
      <span className={`${styles.count} ${countClass('changed')}`} data-testid="compare-count-changed">
        变更 {counts.changed}
      </span>
      <span className={styles.count} data-testid="compare-count-unchanged">
        未变 {counts.unchanged}
      </span>
      <span className={`${styles.count} ${countClass('removed')}`} data-testid="compare-count-removed">
        已移除 {counts.removed}
      </span>
      <span className={`${styles.count} ${styles.countIgnored}`} data-testid="compare-count-ignored">
        忽略 {counts.ignored}
      </span>
    </div>
  )
}

function changeClass(change: string): string {
  if (change === 'added') return styles.changeAdded!
  if (change === 'changed') return styles.changeChanged!
  if (change === 'removed') return styles.changeRemoved!
  return styles.changeUnchanged!
}

function rowHint(change: string): string {
  if (change === 'added') return '新文件，按需上传'
  if (change === 'changed') return '摘要已变，需重新上传'
  if (change === 'unchanged') return '已存在，不重复上传'
  return '本地已无此文件（不自动删除）'
}

type RowProps = {
  file: ComparisonFileView
  options: readonly LibraryOption[]
  categories: Readonly<Record<string, string>>
  selected: ReadonlySet<string>
  disabled: boolean
  onToggle: (path: string) => void
  onCategory: (path: string, value: string) => void
}

function CategoryCell({
  file,
  options,
  categories,
  disabled,
  onCategory,
}: Omit<RowProps, 'selected' | 'onToggle'>) {
  if (!file.uploadRequired) return <span className={styles.muted}>—</span>
  return (
    <select
      className={styles.cellSelect}
      data-testid="compare-category"
      aria-label={`上传分类 ${file.relativePath}`}
      value={categories[file.relativePath] ?? 'hook'}
      disabled={disabled}
      onChange={(event) => onCategory(file.relativePath, event.target.value)}
    >
      {options.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

function ComparisonRow({ file, options, categories, selected, disabled, onToggle, onCategory }: RowProps) {
  const size = file.local?.size ?? file.remote?.size
  return (
    <tr
      data-testid="compare-row"
      data-path={file.relativePath}
      data-change={file.change}
      data-upload-required={String(file.uploadRequired)}
    >
      <td>
        {file.uploadRequired ? (
          <input
            type="checkbox"
            data-testid="compare-select"
            aria-label={`选择上传 ${file.relativePath}`}
            checked={selected.has(file.relativePath)}
            disabled={disabled}
            onChange={() => onToggle(file.relativePath)}
          />
        ) : (
          <input type="checkbox" disabled aria-label="无需上传" />
        )}
      </td>
      <td className={styles.pathCell}>{file.relativePath}</td>
      <td>
        <span className={`${styles.change} ${changeClass(file.change)}`}>{changeLabel(file.change)}</span>
      </td>
      <td>{size === undefined ? '—' : formatBytes(size)}</td>
      <td>
        <CategoryCell
          file={file}
          options={options}
          categories={categories}
          disabled={disabled}
          onCategory={onCategory}
        />
      </td>
      <td className={styles.muted}>{rowHint(file.change)}</td>
    </tr>
  )
}

function ComparisonRows(props: {
  comparison: LibraryComparison
  options: readonly LibraryOption[]
  categories: Readonly<Record<string, string>>
  selected: ReadonlySet<string>
  disabled: boolean
  onToggle: (path: string) => void
  onCategory: (path: string, value: string) => void
}) {
  const { comparison, options, categories, selected, disabled, onToggle, onCategory } = props
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>选</th>
            <th>本机相对路径</th>
            <th>比对</th>
            <th>大小</th>
            <th>上传分类</th>
            <th>说明</th>
          </tr>
        </thead>
        <tbody>
          {comparison.files.map((file) => (
            <ComparisonRow
              key={file.relativePath}
              file={file}
              options={options}
              categories={categories}
              selected={selected}
              disabled={disabled}
              onToggle={onToggle}
              onCategory={onCategory}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function IgnoredRows({ comparison }: { comparison: LibraryComparison }) {
  if (comparison.ignored.length === 0) return null
  return (
    <ul className={styles.ignoredList} data-testid="compare-ignored-list">
      {comparison.ignored.map((entry) => (
        <li key={entry.relativePath} data-testid="compare-ignored-row" data-path={entry.relativePath}>
          <span className={styles.pathCell}>{entry.relativePath}</span>
          <span>{ignoredLabel(entry.reason)}</span>
        </li>
      ))}
    </ul>
  )
}

export function ComparisonTable(props: {
  comparison: LibraryComparison
  options: readonly LibraryOption[]
  categories: Readonly<Record<string, string>>
  selected: ReadonlySet<string>
  disabled: boolean
  onToggle: (path: string) => void
  onCategory: (path: string, value: string) => void
}) {
  return (
    <>
      <details
        open={
          props.comparison.counts.added + props.comparison.counts.changed + props.comparison.counts.ignored >
          0
        }
      >
        <summary>比对明细 · {props.comparison.files.length} 项</summary>
        <ComparisonSummary comparison={props.comparison} />
        <ComparisonRows {...props} />
        <IgnoredRows comparison={props.comparison} />
      </details>
    </>
  )
}
