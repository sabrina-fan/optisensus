export const MP002_CONTRACT = {
  version: '0.2.0',
  sha256: '68ee6c60eb13569844df30729ad9a5b66baf594e62b63120ff07d53493a5d162',
} as const

export const MP002_PATHS = {
  uploads: '/v1/storage/uploads',
  upload: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}`,
  uploadGrant: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}/grant`,
  uploadComplete: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}/complete`,
  asset: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}`,
  holds: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}/holds`,
  hold: (versionId: string, holderId: string) =>
    `/v1/storage/assets/${encodeURIComponent(versionId)}/holds/${encodeURIComponent(holderId)}`,
  readGrants: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}/read-grants`,
  renewGrant: (grantId: string) => `/v1/storage/grants/${encodeURIComponent(grantId)}/renew`,
  writeGrants: '/v1/storage/write-grants',
  writeComplete: (writeId: string) => `/v1/storage/write-grants/${encodeURIComponent(writeId)}/complete`,
  cosGrant: (grantId: string) => `/v1/cos/grants/${encodeURIComponent(grantId)}`,
} as const
