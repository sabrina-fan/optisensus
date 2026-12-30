import { ControlledHttpsClient, ControlledNetworkError, type ControlledHeaders } from './network.ts'

export type CyCc0FetchResult = {
  status: number
  headers: ControlledHeaders
  bytes: Buffer
}

export type CyCc0Fetch = {
  get(url: string): Promise<CyCc0FetchResult>
}

export class ControlledCyCc0Source implements CyCc0Fetch {
  private readonly client: ControlledHttpsClient

  constructor(client: ControlledHttpsClient) {
    this.client = client
  }

  async get(url: string): Promise<CyCc0FetchResult> {
    try {
      const response = await this.client.get(url)
      return { status: response.status, headers: response.headers, bytes: response.bytes }
    } catch (error) {
      if (error instanceof ControlledNetworkError && error.code === 'http_status' && error.status)
        return { status: error.status, headers: {}, bytes: Buffer.alloc(0) }
      throw error
    }
  }
}
