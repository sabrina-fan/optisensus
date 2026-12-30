import { expect, test } from 'vitest'
import { validateCoverage } from './business-api.mts'
import { auditClients } from './business-api-clients.mts'
import { matchMedia } from './business-api-evidence.mts'
import { nativeReads, responseFields } from './business-api-media.mts'
import { operation } from './business-api-test-fixtures.mts'

function stateFactoryFiles() {
  const library =
    "function request(url:string){return fetch(url)}\nexport function libraryApi(){return {preview:()=>request('/library/read-grants')}}"
  const review = "export function issueSegmentPreviewGrant(){return fetch('/segments/read-grants')}"
  const libraryManager = `
    import { useState } from 'react'
    import { libraryApi } from '../lib/jm-library-client.ts'
    type Tools = { api: ReturnType<typeof libraryApi> }
    export function LibraryMedia({ api, role }: Tools & { role: string }) {
      const [url, setUrl] = useState('')
      function preview() { run(async () => setUrl(await api.preview('id', role))) }
      return <>
        {role === 'person' ? <video src={url}/> : null}
        {role === 'voice' ? <audio src={url}/> : null}
      </>
    }
  `
  const generationResult = `
    import { useState } from 'react'
    import { issueSegmentPreviewGrant } from '../lib/jm-review-client.ts'
    export function GenerationPreview() {
      const [url, setUrl] = useState('')
      function open() {
        void runAuthoringTask({
          work: () => issueSegmentPreviewGrant('w', 'p', 't', 0, 'v'),
          success: (grant) => { setUrl(grant.url) },
        })
      }
      return <video src={url}/>
    }
  `
  const studioFilm = `
    import { useState } from 'react'
    import { issueSegmentPreviewGrant } from '../lib/jm-review-client.ts'
    import { libraryApi } from '../lib/jm-library-client.ts'
    async function clipUrl({ version, person }: { version: string | null; person: string }) {
      if (version) {
        const grant = await issueSegmentPreviewGrant('w', 'p', 't', 0, version)
        return grant.url
      }
      return libraryApi().preview(person, 'person')
    }
    export function Clip() {
      const [url, setUrl] = useState('')
      function open() { void runAuthoringTask({ work: () => clipUrl(props), success: setUrl }) }
      return <video src={url}/>
    }
  `
  return new Map([
    ['apps/web/lib/jm-library-client.ts', library],
    ['apps/web/lib/jm-review-client.ts', review],
    ['apps/web/app/LibraryManager.tsx', libraryManager],
    ['apps/web/app/GenerationResult.tsx', generationResult],
    ['apps/web/app/StudioFilm.tsx', studioFilm],
  ])
}

function wrapperMediaFiles() {
  const editor = "export function requestEditorAssetReadUrl(){return fetch('/api/read-grants')}"
  const hook = `
    import { useState } from 'react'
    import { requestEditorAssetReadUrl } from '../lib/editor.ts'
    export function usePreview() {
      const [url, setUrl] = useState('')
      void requestEditorAssetReadUrl('x').then((value) => setUrl(value))
      return { url }
    }
  `
  const panel = `
    import { usePreview } from '../lib/preview-hook.ts'
    function Show({ preview }: { preview: { url: string } }) { return <img src={preview.url}/> }
    export function Panel() { const preview = usePreview(); return <Show preview={preview}/> }
  `
  const picture = `
    import { useState } from 'react'
    import { requestEditorAssetReadUrl } from '../lib/editor.ts'
    function Picture({ playback, kind }: { playback?: string; kind: string }) {
      const [url, setUrl] = useState('')
      void requestEditorAssetReadUrl('x').then((value) => setUrl(value))
      const src = playback ?? url
      return kind === 'image'
        ? <img src={src}/>
        : <video src={src}/>
    }
    export function Wrapper(props: { playback?: string; kind: string }) { return <Picture {...props}/> }
    export function View({ source }: { source: { playbackUrl: string } | null }) {
      return <Wrapper {...(source ? { playback: source.playbackUrl, kind: 'video' } : { kind: 'video' })}/>
    }
  `
  return new Map([
    ['apps/web/lib/editor.ts', editor],
    ['apps/web/lib/preview-hook.ts', hook],
    ['apps/web/app/Panel.tsx', panel],
    ['apps/web/app/Picture.tsx', picture],
  ])
}

test('媒体别名必须绑定实际签发、回调和组件属性', () => {
  const code = `import { requestAssetReadUrl } from './client.ts'
    function Player({url}) { return <video src={url}/> }
    function Panel(){
      const [url, setUrl] = useState('')
      requestAssetReadUrl(id).then(value => setUrl(value))
      const src = fallback ?? url
      return <><Player url={src}/><img data-src={url}/><Fake src={url}/></>
    }`
  const scan = (source: string) => nativeReads(new Map([['apps/web/example.tsx', source]]))
  expect(scan(code)).toMatchObject([{ line: 2, expression: 'src={url}', issuer: 'requestAssetReadUrl' }])
  for (const fake of [
    code.replace('setUrl(value)', 'setUrl(local)'),
    code.replace('url={src}', 'url={local}'),
    code.replace('fallback ?? url', 'URL.createObjectURL(blob)'),
    code.replace('requestAssetReadUrl(id)', 'fake(id)'),
    code.replace('video src', 'Widget src'),
  ])
    expect(scan(fake)).toEqual([])
})

test('状态写入沿真实工厂与授权分支定位，不把同名方法和未消费回调当证据', () => {
  const files = stateFactoryFiles()
  const libraryManager = files.get('apps/web/app/LibraryManager.tsx')!
  const generationResult = files.get('apps/web/app/GenerationResult.tsx')!
  const studioFilm = files.get('apps/web/app/StudioFilm.tsx')!
  const scan = () => nativeReads(files)
  expect(scan().filter((item) => item.path.endsWith('LibraryManager.tsx'))).toMatchObject([
    { issuer: 'preview' },
    { issuer: 'preview' },
  ])
  expect(scan().filter((item) => item.path.endsWith('GenerationResult.tsx'))).toMatchObject([
    { issuer: 'issueSegmentPreviewGrant' },
  ])
  const studio = scan().filter((item) => item.path.endsWith('StudioFilm.tsx'))
  expect(studio).toHaveLength(2)
  expect(new Set(studio.map((item) => item.line)).size).toBe(1)
  expect(studio.map((item) => item.issuer).sort((a, b) => (a ?? '').localeCompare(b ?? ''))).toEqual([
    'issueSegmentPreviewGrant',
    'preview',
  ])

  files.set(
    'apps/web/app/LibraryManager.tsx',
    `import { useState } from 'react'
     type Tools = { api: { preview: () => Promise<string> } }
     export function LibraryMedia({ api }: Tools) {
       const [url, setUrl] = useState('')
       function open() { run(async () => setUrl(await api.preview())) }
       return <video src={url}/>
     }`,
  )
  expect(scan().filter((item) => item.path.endsWith('LibraryManager.tsx'))).toEqual([])
  files.set('apps/web/lib/jm-library-client.ts', "export function libraryApi(){return {preview:()=>'/fake'}}")
  files.set('apps/web/app/LibraryManager.tsx', libraryManager)
  expect(scan().filter((item) => item.path.endsWith('LibraryManager.tsx'))).toEqual([])
  files.set(
    'apps/web/app/GenerationResult.tsx',
    generationResult.replace('setUrl(grant.url)', 'setOther(grant.url)'),
  )
  expect(scan().filter((item) => item.path.endsWith('GenerationResult.tsx'))).toEqual([])
  files.set(
    'apps/web/app/StudioFilm.tsx',
    studioFilm.replace("return libraryApi().preview(person, 'person')", "return '/fake'"),
  )
  expect(
    scan()
      .filter((item) => item.path.endsWith('StudioFilm.tsx'))
      .map((item) => item.issuer),
  ).toEqual(['issueSegmentPreviewGrant'])
})

test('包装钩子与组件展开沿真实绑定还原签发，字段来源不被错方法替代', () => {
  const files = wrapperMediaFiles()
  const picture = files.get('apps/web/app/Picture.tsx')!
  const scan = () => nativeReads(files)
  expect(scan().filter((item) => item.path.endsWith('Panel.tsx'))).toMatchObject([
    { issuer: 'requestEditorAssetReadUrl' },
  ])
  expect(scan().filter((item) => item.path.endsWith('Picture.tsx'))).toMatchObject([
    { issuer: 'requestEditorAssetReadUrl' },
    { field: 'playbackUrl' },
  ])

  files.set('apps/web/lib/preview-hook.ts', "export function usePreview(){return {url:'/fake'}}")
  expect(scan().filter((item) => item.path.endsWith('Panel.tsx'))).toEqual([])
  files.set(
    'apps/web/app/Picture.tsx',
    picture.replace(
      "<Wrapper {...(source ? { playback: source.playbackUrl, kind: 'video' } : { kind: 'video' })}/>",
      "<Wrapper kind='video'/>",
    ),
  )
  expect(
    scan()
      .filter((item) => item.path.endsWith('Picture.tsx'))
      .map((item) => item.field),
  ).toEqual([undefined, undefined])
})

test('同一行的不同授权来源逐一匹配，单一来源不能重复顶替两条读取', () => {
  const entry = 'apps/web/app/StudioFilm.tsx'
  const media = [
    { path: entry, line: 204, kind: 'embed', expression: 'src={url}', issuer: 'preview' },
    {
      path: entry,
      line: 204,
      kind: 'embed',
      expression: 'src={url}',
      issuer: 'issueSegmentPreviewGrant',
    },
  ]
  const base = {
    ...operation,
    entry,
    kind: 'api' as const,
    method: 'GET',
    path: '{grantUrl}',
    test: 'apps/web/test/jm.spec.mts',
    mediaLine: 204,
  }
  const preview = {
    ...base,
    client: 'jm.library.libraryApi.preview',
    operation: '读取人物参考授权视频',
  }
  const grant = {
    ...base,
    client: 'jm.review.issueSegmentPreviewGrant',
    operation: '读取当前片段授权视频',
  }
  const matched = matchMedia(media, [grant, preview])
  expect(matched.errors).toEqual([])
  expect(matched.matched.size).toBe(2)

  const repeated = matchMedia(media, [preview, { ...preview, operation: '读取音色授权音频' }])
  expect(repeated.matched.size).toBe(1)
  expect(repeated.errors.join()).toContain('无对应媒体读取')
  const duplicateSource = matchMedia([media[0]!, { ...media[0]! }], [preview, grant])
  expect(duplicateSource.matched.size).toBe(1)
  expect(duplicateSource.errors.join()).toContain('无对应媒体读取')
  expect(matchMedia([media[0]!], [preview, grant]).matched.size).toBe(1)
  expect(matchMedia([media[1]!], [preview]).matched.size).toBe(0)
  expect(matchMedia([media[0]!], [grant]).matched.size).toBe(0)
  expect(matchMedia(media, [{ ...preview, client: 'jm.library.libraryApi.upload' }]).matched.size).toBe(0)
  expect(matchMedia(media, [{ ...preview, mediaLine: 205 }]).errors.join()).toContain('无对应媒体读取')
  expect(matchMedia(media, [{ ...preview, method: 'POST' }]).matched.size).toBe(0)
})

test('间接授权只能来自该方法返回类型可达的完整播放凭据', () => {
  const file = 'apps/web/lib/reference-proposal-client.ts'
  expect(responseFields(file, 'analyzeReference')).toContain('playback.url')
  expect(responseFields(file, 'referenceBasePath')).not.toContain('playback.url')
  expect(responseFields(file, 'missing')).toEqual(new Set())
})

test('组件属性展开及父子传参必须追到签发，本地 Blob 和 data 缩略图不计', () => {
  const code = [
    "import { requestEditorAssetReadUrl } from '../lib/editor.ts'",
    'function Media({ url }: { url: string }) {',
    '  const common = { src: url }',
    '  return <><video {...common} /><audio src={blob} /><img src={thumb} /></>',
    '}',
    'export function Preview() {',
    "  const [url, setUrl] = useState('')",
    "  requestEditorAssetReadUrl('x').then((value) => setUrl(value))",
    '  const blob = URL.createObjectURL(new Blob())',
    "  const thumb = 'data:image/png;base64,AA'",
    '  return <Media url={url || undefined} />',
    '}',
  ].join('\n')
  const path = 'apps/web/app/Preview.tsx'
  const scan = (source: string) => nativeReads(new Map([[path, source]]))
  const reads = scan(code)
  expect(reads).toHaveLength(1)
  expect(reads[0]).toMatchObject({ path, line: 4, issuer: 'requestEditorAssetReadUrl' })
  expect(reads[0]?.expression).toContain('<video')
  expect(scan(code.replace("requestEditorAssetReadUrl('x')", "localFake('x')"))).toEqual([])
  expect(scan(code.replace('url || undefined', 'blob'))).toEqual([])
  expect(scan(code.replace('url={url || undefined}', 'url={thumb}'))).toEqual([])
})

test('授权直传只标记实际把 grant 送入 GET 的客户端，错动词或假地址不复用直传证据', () => {
  const client = 'ic.voiceClone.previewAudio'
  const build = (
    call: string,
    { method, destination = 'url' }: { method?: string; destination?: string } = {},
  ) =>
    new Map([
      ['apps/web/lib/business-api/ic.ts', "export * as voiceClone from '../voice-clone-client.ts'"],
      [
        'apps/web/lib/voice-clone-client.ts',
        [
          'function checkedGrant(value: any) { const g = value; return { url: mediaUrl(g.url) } }',
          'function mediaUrl(x: string) { return x }',
          'async function read(): Promise<any> { return {} }',
          `function download(url: URL) { return fetch(${destination}, { ${method ? "method: '" + method + "'" : "cache: 'no-store'"} }) }`,
          `export async function previewAudio() { const data = await read(); const { url } = ${call}; return download(url) }`,
        ].join('\n'),
      ],
    ])
  const audit = (files: Map<string, string>) =>
    auditClients(files, { 'ic.voiceClone': ['previewAudio'] }, {}, [
      { client, method: 'GET', path: '{grantUrl}' },
    ])
  expect(audit(build('checkedGrant(data.grant)')).directGrants.has(client)).toBe(true)
  expect(audit(build('checkedGrant(local)')).directGrants.has(client)).toBe(false)
  expect(audit(build('checkedGrant(data.grant)', { method: 'POST' })).directGrants.has(client)).toBe(false)
  expect(audit(build('{ url: "/api/fake" }')).directGrants.has(client)).toBe(false)
  expect(
    audit(build('checkedGrant(data.grant)', { destination: '"/api/fake"' })).directGrants.has(client),
  ).toBe(false)
})

test('有导出但功能未登记其命名空间仍阻断', () => {
  expect(() =>
    validateCoverage(
      { ic: [operation] },
      [{ id: 'IC-007', groups: ['ic.canvas'] }],
      { 'ic.image': ['fetchImageProjects'] },
      {},
    ),
  ).toThrow(Error)
})

test('新工厂只接受真实成员，清单下载与授权文件下载不可互换', () => {
  const factories = {
    'shared.projectIntent.createProjectIntent': ['submit', 'reset'],
    'shared.delivery.createDeliveryDownloads': ['downloadItem', 'downloadManifest'],
  }
  const catalog = {
    'shared.projectIntent': ['createProjectIntent'],
    'shared.delivery': ['createDeliveryDownloads'],
  }
  const validate = (client: string, path: string) =>
    validateCoverage(
      { shared: [{ ...operation, features: ['SH-001'], client, path }] },
      [{ id: 'SH-001', groups: Object.keys(catalog) }],
      catalog,
      factories,
    )
  validate('shared.projectIntent.createProjectIntent.submit', '/api/workbench')
  validate('shared.delivery.createDeliveryDownloads.downloadItem', '{grantUrl}')
  expect(() => validate('shared.delivery.createDeliveryDownloads.downloadManifest', '{grantUrl}')).toThrow(
    Error,
  )
  expect(() => validate('shared.projectIntent.createProjectIntent.reset', '/api/workbench')).toThrow(Error)
})

test('授权模板只允许分片上传及授权读取，动作、客户端和动词必须配套', () => {
  const validate = (method: string, path: string, client = 'shared.upload.sendUploadPart') =>
    validateCoverage(
      { ic: [{ ...operation, client, method, path }] },
      [{ id: 'IC-007', groups: ['shared.upload', 'ic.image'] }],
      { 'shared.upload': ['sendUploadPart'], 'ic.image': ['fetchImageProjects'] },
      {},
    )
  for (const separator of ['?', '&']) {
    const part = '{grantUrl}' + separator + 'partNumber={partNumber}'
    validate('PUT', part)
    for (const action of ['prepare', 'confirm']) validate('POST', part + '&action=' + action)
    for (const suffix of ['', '&action=delete', '&action=confirm&extra=1', '&action=prepare#x'])
      expect(() => validate('POST', part + suffix)).toThrow(Error)
    expect(() => validate('PUT', part + '&action=confirm')).toThrow(Error)
    expect(() => validate('PUT', part, operation.client)).toThrow(Error)
  }
  validate('PUT', '{grantUrl}')
  expect(() => validate('GET', '{grantUrl}')).toThrow(Error)
  expect(() => validate('GET', '{grantUrl}', operation.client)).toThrow(Error)
})
