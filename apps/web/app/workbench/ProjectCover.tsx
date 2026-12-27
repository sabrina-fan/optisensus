import type { WorkbenchKind } from '../../lib/workbench-model.ts'

function Nodes() {
  return (
    <g fill="none" strokeWidth="2">
      <path stroke="#ffc657" d="M116 51 C163 51 136 87 201 87 M116 132 C168 132 141 103 201 103" />
      <rect x="43" y="23" width="74" height="54" rx="9" fill="#473323" stroke="#fbb844" />
      <path stroke="#ffd47e" strokeWidth="5" d="M68 40h24 M80 40v23" />
      <rect x="43" y="103" width="74" height="54" rx="9" fill="#592f26" stroke="#ff8258" />
      <path fill="#ff946b" d="M54 145l15-19 11 10 12-17 15 26Z" />
      <rect x="194" y="54" width="83" height="83" rx="13" stroke="#fb7185" fill="#582737" />
      <path fill="#fb7185" d="M227 80v31l24-15Z" />
    </g>
  )
}

function Tracks({ voice }: { voice: boolean }) {
  return (
    <>
      {voice ? (
        <g fill="#8addca">
          <rect x="145" y="24" width="30" height="54" rx="15" />
          <path
            stroke="#8addca"
            strokeWidth="5"
            fill="none"
            d="M135 61a25 25 0 0 0 50 0M160 86v12M147 98h26"
          />
        </g>
      ) : (
        <g transform="translate(32 30)">
          <rect width="256" height="72" rx="7" fill="#3c3736" />
          {[0, 1, 2].map((i) => (
            <g key={i} transform={'translate(' + (6 + i * 83) + ' 8)'}>
              <rect width="78" height="56" rx="4" fill={['#ba6051', '#866d82', '#447c79'][i]} />
              <circle cx="52" cy="18" r="9" fill="#ffdfa2" />
              <path d="M0 54Q34 12 78 46V56H0Z" fill="#1e2125" opacity=".65" />
            </g>
          ))}
        </g>
      )}
      {Array.from({ length: 55 }, (_, i) => {
        const h = 3 + Math.abs(Math.cos(i * 0.34) * Math.sin(i * 1.75)) * 21
        return (
          <path
            key={i}
            d={`M${25 + i * 5} ${132 - h}v${2 * h}`}
            stroke={voice ? '#82d4c1' : '#ecad62'}
            strokeWidth="3"
            strokeLinecap="round"
          />
        )
      })}
    </>
  )
}

// 项目摘要没有媒体封面，用项目名称派生色调，避免请求未授权的媒体。
export function ProjectCover({ kind, name }: { kind: WorkbenchKind; name?: string }) {
  const hue = name
    ? Array.from(name).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)
    : { ic: 18, cy: 260, jm: 184 }[kind]
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <rect x="-100%" width="300%" height="180" fill={`hsl(${hue} 22% 16%)`} />
      {kind === 'ic' ? <Nodes /> : <Tracks voice={kind === 'jm'} />}
    </svg>
  )
}
