const nodeId = /^[A-Za-z0-9._:-]{1,128}$/u
const singleKeys = ['expectedVersion', 'nodeId', 'sha256', 'x', 'y', 'sourceNodeId']
const png = [137, 80, 78, 71, 13, 10, 26, 10]
const zip = [80, 75, 3, 4]

export function isCanvasPng(segments: readonly string[]) {
  return segments[3] === 'media' && segments[4] === 'png'
}

function coordinate(value: string | null) {
  return value !== null && /^-?\d+(?:\.\d+)?$/u.test(value) && Number.isFinite(Number(value))
}

function validSingleImage(params: URLSearchParams) {
  if (![...params.keys()].every((key) => singleKeys.includes(key))) return false
  const id = params.get('nodeId') ?? ''
  return (
    nodeId.test(id) &&
    id !== params.get('sourceNodeId') &&
    /^[a-f0-9]{64}$/u.test(params.get('sha256') ?? '') &&
    coordinate(params.get('x')) &&
    coordinate(params.get('y'))
  )
}

export function canvasPngContentType(request: Request, params: URLSearchParams) {
  const version = params.get('expectedVersion') ?? ''
  if (!/^[1-9]\d{0,15}$/u.test(version) || !Number.isSafeInteger(Number(version))) return
  if (request.headers.has('content-encoding') || new Set(params.keys()).size !== params.size) return
  const source = params.get('sourceNodeId')
  if (source !== null && !nodeId.test(source)) return
  switch (request.headers.get('content-type')?.toLowerCase()) {
    case 'image/png':
      return validSingleImage(params) ? 'image/png' : undefined
    case 'application/zip':
      // The API has a bounded binary parser. Only this operation accepts a group of PNGs.
      return source && params.size === 2 ? 'application/octet-stream' : undefined
    default:
      return
  }
}

export function canvasPngSignature(body: ArrayBuffer | undefined, type: string) {
  if (!body) return false
  const bytes = new Uint8Array(body)
  return (type === 'image/png' ? png : zip).every((value, i) => bytes[i] === value)
}
