import type { WorkbenchKind } from '../../lib/workbench-model.ts'
import styles from './poster.module.css'

function CanvasPoster() {
  return (
    <svg viewBox="0 0 360 202" fill="none" strokeWidth="1.7">
      <path stroke="#ffb000" d="M124 57C178 57 167 91 213 91" />
      <path stroke="#ff7317" d="M124 145C169 145 171 111 213 111" />
      <g fill="#ffb000">
        <rect
          x="43"
          y="27"
          width="82"
          height="61"
          rx="11"
          stroke="currentColor"
          color="#ffb000"
          fillOpacity=".1"
        />
        <path d="M72 45h25v7h-2q0-5-8-5v18l5 1v2H77v-2l5-1V47q-8 0-8 5h-2z" />
      </g>
      <g fill="#ff6a17">
        <rect x="43" y="115" width="82" height="61" rx="11" stroke="#ff6a17" fillOpacity=".13" />
        <path d="m55 162 15-20 11 12 14-21 18 29z" />
      </g>
      <g fill="#f44170">
        <rect x="212" y="59" width="102" height="85" rx="12" stroke="#f44170" fillOpacity=".16" />
        <path d="m255 87 22 15-22 15z" />
      </g>
    </svg>
  )
}

const wave = Array.from({ length: 70 }, (_, i) =>
  Math.round(2 + 12 * Math.abs(Math.sin(i * 2.38) * Math.cos(i * 0.18 + 2))),
)

function SoundWave() {
  return (
    <svg viewBox="0 0 350 20" preserveAspectRatio="none" className={styles.wave}>
      {wave.map((height, i) => (
        <rect key={i} x={i * 5} y={10 - height / 2} width="3.4" height={height} rx="1.7" />
      ))}
    </svg>
  )
}

export function StudioPoster({ kind }: { kind: WorkbenchKind }) {
  return (
    <div className={styles.poster} data-kind={kind} aria-hidden="true">
      {kind === 'ic' ? (
        <CanvasPoster />
      ) : (
        <>
          {kind === 'cy' && (
            <span className={styles.strip}>
              <i />
              <i />
              <i />
            </span>
          )}
          <SoundWave />
        </>
      )}
    </div>
  )
}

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
