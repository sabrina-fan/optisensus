const paths = {
  平移: 'M4 11V5h6M14 5h6v6M20 14v5h-6M10 19H4v-5M8 9h8v6H8z',
  分组: 'M6 6h12v12H6zM4 4h4v4H4zM16 4h4v4h-4zM4 16h4v4H4zM16 16h4v4h-4z',
  删除: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  撤销: 'M9 5l-6 6 6 6M4 11h11a5 5 0 0 1 0 10',
  重做: 'M15 5l6 6-6 6M20 11H9a5 5 0 0 0 0 10',
  地图: 'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15M15 6v15',
  适应: 'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5',
  连线: 'M7 6h3q4 0 4 5t4 6M3 4h4v4H3zM17 15h4v4h-4z',
  复制: 'M4 4h11v4M4 4v11h4M9 9h11v11H9z',
  属性: 'M4 7h5m4 0h7M9 5h4v4H9zM4 17h9m4 0h3M13 15h4v4h-4z',
  下载: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  画布库: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  创作工具: 'M4 4h6v6H4zM14 14h6v6h-6zM14 7h4v7M10 17H6v-7',
  画布助手: 'M9 3q0 8 8 8-8 0-8 9 0-9-7-9 7 0 7-8zM18 2v6m-3-3h6M19 15v6m-3-3h6',
  节点工具: 'M3 5h18v12H3zM12 17v4M8 21h8M7 9h10M7 13h5',
}
export function BoardIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
