import type { UsageAmount } from './usage-amount.ts'
import type { PartGrant } from './upload-grant.ts'
import type { FrameMapping, FrameMediaTime, StudioProbeTiming } from './frame-studio-rational.ts'

export type StudioClientError = {
  readonly status: number
  readonly code?: string
  readonly message: string
  readonly network: boolean
  readonly retryable?: boolean
}

export type StudioResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: StudioClientError }

export type StudioUpload = {
  readonly direct?: PartGrant
  readonly uploadId: string
  readonly status: string
  readonly fileName: string
  readonly contentType: string
  readonly byteSize: number
  readonly partSizeBytes: number
  readonly partCount: number
  readonly uploadedParts: readonly {
    readonly partNumber: number
    readonly byteSize: number
    readonly sha256: string
  }[]
  readonly expiresAt: string
  readonly versionId?: string
}

export type StudioAssetVersion = {
  readonly versionId: string
  readonly fileName: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly versionNumber: number
}

export type StudioAsset = {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly purpose: string
  readonly status: string
  readonly versionCount: number
  readonly currentVersion: StudioAssetVersion | null
}

export type StudioProbe = StudioProbeTiming & {
  readonly width: number
  readonly height: number
  readonly codedWidth: number
  readonly codedHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly hasAudio: boolean
  readonly videoCodec: string
  readonly formatName: string
  readonly assetVersionId: string
  readonly sourceObjectVersion: string
}

export type StudioDisplay = {
  readonly displayWidth: number
  readonly displayHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly screenshotWidth: number
  readonly screenshotHeight: number
}

export type StudioSource = {
  readonly assetId: string | null
  readonly versionId: string
  readonly fileName: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
  readonly contentType: string
}

export type StudioReadinessView = {
  readonly state: 'uploading' | 'confirming' | 'locatable' | 'failed'
  readonly reason: string | null
  readonly message: string
  readonly upload?: {
    readonly status: string
    readonly uploadedPartCount: number
    readonly partCount: number
    readonly expiresAt?: string
    readonly versionId?: string
  }
  readonly probe?: StudioProbe
  readonly display?: StudioDisplay
  readonly mapping?: FrameMapping
}

export type StudioReadinessResponse = {
  readonly readiness: StudioReadinessView
  readonly source?: StudioSource
  readonly probe?: StudioProbe
  readonly display?: StudioDisplay
  readonly mapping?: FrameMapping
}

export type StudioPreviewLink = {
  readonly token: string
  readonly jobId: string
  readonly assetVersionId: string
  readonly outputObjectVersion: string
  readonly issuedAt: string
  readonly expiresAt: string
  readonly ttlSeconds: number
  readonly reexecuted: boolean
}

export type StudioJobEvent = {
  readonly seq: number
  readonly type: string
  readonly payload: Record<string, unknown>
  readonly createdAt: string
}

export type StudioJobOutput = {
  readonly format?: string
  readonly contentType?: string
  readonly byteSize?: number
  readonly sha256?: string
  readonly objectVersion?: string
  readonly width?: number
  readonly height?: number
  readonly actual?: FrameMediaTime
  readonly verification?: Record<string, unknown>
  readonly registration?: Record<string, unknown>
  readonly usage?: Record<string, unknown>
}

export type StudioJobReservation = {
  readonly reservationId: string
  readonly model: string
  readonly unit: string
  readonly status: string
  readonly estimatedAmount: UsageAmount
  readonly measuredQuantity: UsageAmount
  readonly settledAmount: UsageAmount
  readonly reversedAmount: UsageAmount
  readonly releasedAmount?: UsageAmount
  readonly releaseReason: string | null
}

export type StudioJobView = {
  readonly jobId: string
  readonly intentKey: string
  readonly status: string
  readonly progress: number
  readonly executionId: string | null
  readonly executionStatus: string | null
  readonly usageId: string | null
  readonly error: {
    readonly code?: string
    readonly message?: string
    readonly retryable?: boolean
    readonly settlement?: string
  } | null
  readonly cancelRequested: boolean
  readonly cancelState: string | null
  readonly output: StudioJobOutput | null
  readonly createdAt: string
  readonly terminalAt: string | null
  readonly source: {
    readonly versionId: string
    readonly fileName?: string
    readonly sha256?: string
    readonly byteSize?: number
    readonly objectVersion?: string
    readonly width?: number
    readonly height?: number
    readonly authorizationState?: string
    readonly authorizationExpiresAt?: string
  }
  readonly intentContext: {
    readonly projectRevision?: number
    readonly playerVersion?: {
      readonly versionId: string
      readonly fileName: string
      readonly kind: string
      readonly marker: string
    }
    readonly mapping?: FrameMapping
    readonly requestPoint?: FrameMediaTime
    readonly attachmentsBefore?: number
    readonly attachmentCount?: number
    readonly attachments?: readonly Record<string, unknown>[]
  }
  readonly reservations: readonly StudioJobReservation[]
  readonly reconciliation?: Record<string, unknown> | undefined
}

export type StudioPreviewLinkResult =
  | { readonly ok: true; readonly link: StudioPreviewLink }
  | { readonly ok: false; readonly error: StudioClientError }

export type StudioPreviewFetch =
  | {
      readonly ok: true
      readonly status: number
      readonly blob: Blob
      readonly contentType: string
      readonly contentRange: string | null
      readonly acceptRanges: string | null
    }
  | { readonly ok: false; readonly error: StudioClientError }
