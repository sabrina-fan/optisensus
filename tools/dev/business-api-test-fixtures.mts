import { readFileSync } from 'node:fs'

export const operation = {
  features: ['IC-007'],
  operation: '读取图像工程',
  entry: 'apps/web/lib/image-creation-client.ts',
  client: 'ic.image.fetchImageProjects',
  method: 'GET',
  path: '/api/workbench/workspaces/{workspaceId}/workbenches/ic/projects',
  test: '',
  reason: '夹具未提供测试证据',
  kind: 'api',
}

export const root = 'apps/web/lib/business-api'
export const domains = ['ic', 'cy', 'jm', 'shared']
export const source = (path: string) => readFileSync(path, 'utf8')
