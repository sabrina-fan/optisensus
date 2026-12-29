'use client'
export function ReloadReview() {
  return (
    <button type="button" className="os-button" onClick={() => window.location.reload()}>
      重新加载
    </button>
  )
}
