import type { WorkbenchKind } from '../../lib/workbench-model.ts'
import styles from './poster.module.css'

const marks = {
  ic: 'M8 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM21 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM8 6h5a3 3 0 0 1 3 3v6M6 9v2a3 3 0 0 0 3 3h2',
  cy: 'M3 10h18v10H3ZM3 10 2 6l17-4 1 4zM6 5l4 3m2-4 4 3M4 14h16',
  jm: 'M3 10v4m4-9v14m5-16v18m5-14v10m4-7v4',
}

export function StudioMark({ kind }: { kind: WorkbenchKind }) {
  return (
    <svg
      className={styles.mark}
      data-kind={kind}
      width="22"
      height="22"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        d={marks[kind]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
