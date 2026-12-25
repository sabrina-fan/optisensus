export type ImageActionState = 'idle' | 'working' | 'success' | 'error' | 'blocked' | 'pending'

export type ImageActionStatus = {
  state: ImageActionState
  code: string
  message: string
}

export type ImageUploadStatus = {
  state: 'idle' | 'uploading' | 'success' | 'error'
  code: string
  message: string
}
