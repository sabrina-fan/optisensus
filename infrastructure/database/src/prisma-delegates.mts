export type Row = Record<string, unknown>

export type RecordDelegate = {
  findMany(args?: Row): Promise<Row[]>
  findFirst(args?: Row): Promise<Row | null>
  findUnique(args: Row): Promise<Row | null>
  create(args: { data: Row }): Promise<Row>
  createMany(args: { data: Row[] }): Promise<{ count: number }>
  update(args: { where: Row; data: Row }): Promise<Row>
  updateMany(args: { where: Row; data: Row }): Promise<{ count: number }>
  deleteMany(args: { where: Row }): Promise<{ count: number }>
  count(args?: Record<string, unknown>): Promise<number>
}

export type ImageOrderDelegate = RecordDelegate & {
  createMany(args: { data: Row[]; skipDuplicates: true }): Promise<{ count: number }>
}

export type AuthModels = {
  user: RecordDelegate
  session: RecordDelegate
  account: RecordDelegate
  verification: RecordDelegate
  organization: RecordDelegate
  member: RecordDelegate
  invitation: RecordDelegate
  passwordResetRequest: RecordDelegate
}
