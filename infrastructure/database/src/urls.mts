export type ConnectionOptions = {
  username: string
  password: string
  database: string
  schema?: string
}

export function connectionUrl(baseUrl: string, options: ConnectionOptions): string {
  const url = new URL(baseUrl)
  url.username = options.username
  url.password = options.password
  url.pathname = `/${options.database}`
  url.search = ''
  url.hash = ''
  if (options.schema !== undefined) url.searchParams.set('schema', options.schema)
  return url.toString()
}

export function databaseAdminUrl(adminUrl: string, database: string): string {
  const url = new URL(adminUrl)
  url.pathname = `/${database}`
  url.search = ''
  url.hash = ''
  return url.toString()
}
