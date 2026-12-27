const paths = {
  settings: 'M3 5h7m3 0h4M3 15h3m3 0h8M10 3h3v4h-3zM6 13h3v4H6z',
  references: 'M2 3h16v14H2zM3 15l5-5 3 3 3-2 4 4M13 6a1.4 1.4 0 1 0 .1 0Z',
  tour: 'M2 5l5-2 6 2 5-2v12l-5 2-6-2-5 2zM7 3v12M13 5v12',
  prompts: 'M2 3h16v14H2zM6 3v14M14 3v14M2 8h4m8 0h4M2 12h4m8 0h4',
  presets: 'M2 3h6v14H2zM11 3h7v6h-7zM11 12h7v5h-7z',
  round: 'M3 9a7 7 0 1 1 2 6M1 6l2 4 4-2M10 6v4l3 2',
  transcribe: 'M7 5a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0zM4 9a6 6 0 0 0 12 0M10 15v3M7 18h6',
  segments: 'M2 10a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 5v5l4 2',
  model: 'M10 2l7 4v8l-7 4-7-4V6zM3 6l7 4 7-4M10 10v8',
  budget: 'M11 1L3 11h6l-1 8 9-11h-7z',
  generation: 'M3 7a7 7 0 0 1 13-1l1 2m0-5v5h-5M17 13A7 7 0 0 1 4 14l-1-2m0 5v-5h5',
  review: 'M8 5h10M8 10h10M8 15h10M2 4l1 1 2-2M2 9l1 1 2-2M2 14l1 1 2-2',
  output: 'M10 2l8 4-8 4-8-4zM2 10l8 4 8-4M2 14l8 4 8-4',
  rename: 'M3 13L14 2l4 4L7 17l-5 1zM11 5l4 4',
}
export function StudioIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
