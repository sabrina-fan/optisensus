export type LatestRequestTicket = Readonly<{ sequence: number }>

// 单一异步读取链路的最新请求凭证；迟到响应不得覆盖后续请求。
export class LatestRequestGate {
  private sequence = 0

  begin(): LatestRequestTicket {
    this.sequence += 1
    return { sequence: this.sequence }
  }

  isCurrent(ticket: LatestRequestTicket): boolean {
    return ticket.sequence === this.sequence
  }

  invalidate(): void {
    this.sequence += 1
  }
}
