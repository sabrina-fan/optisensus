'use client'

import styles from './Library.module.css'
import type { ReactNode } from 'react'
import { formatBytes, type PersonalAssetReceiptView } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetsExportSummary } from '../../../lib/personal-assets-state.ts'

function ReceiptField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.receiptField}>
      <span>{label}</span>
      {children}
    </div>
  )
}

export function PersonalAssetsReceipt({
  receipt,
  lastExport,
}: {
  receipt: PersonalAssetReceiptView | null
  lastExport: PersonalAssetsExportSummary | undefined
}) {
  if (!receipt) {
    return (
      <p className={styles.receipt} data-testid="personal-receipt-empty">
        保存回执加载中…
      </p>
    )
  }
  return (
    <details
      data-testid="personal-receipt"
      data-receipt-id={receipt.receiptId ?? ''}
      data-revision={receipt.revision}
      data-digest={receipt.digest}
      data-entry-count={receipt.entryCount}
    >
      <summary>保存回执 · 修订 {receipt.revision}</summary>
      <div className={styles.receipt}>
        <ReceiptField label="保存回执">
          <code data-testid="personal-receipt-id">{receipt.receiptId ?? '尚未保存'}</code>
        </ReceiptField>
        <ReceiptField label="修订">
          <strong data-testid="personal-receipt-revision">{receipt.revision}</strong>
        </ReceiptField>
        <ReceiptField label="条目数">
          <strong data-testid="personal-receipt-count">{receipt.entryCount}</strong>
        </ReceiptField>
        <div className={`${styles.receiptField} ${styles.receiptDigest}`}>
          <span>内容摘要（SHA-256）</span>
          <code data-testid="personal-receipt-digest">{receipt.digest}</code>
        </div>
        {receipt.savedAt ? (
          <ReceiptField label="保存时间">
            <code>{receipt.savedAt}</code>
          </ReceiptField>
        ) : null}
        {lastExport ? (
          <div
            className={`${styles.receiptField} ${styles.exportSummary}`}
            data-testid="personal-export-summary"
            data-export-sha={lastExport.sha256}
          >
            <span>最近导出</span>
            <span>
              {lastExport.fileName} · {formatBytes(lastExport.byteSize)} · {lastExport.fileCount} 个文件 ·{' '}
              {lastExport.assetCount} 条素材 · <code>{lastExport.sha256}</code>
            </span>
          </div>
        ) : null}
      </div>
    </details>
  )
}
