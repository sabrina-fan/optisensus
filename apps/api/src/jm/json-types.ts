export type JmJsonValue = null | boolean | number | string | JmJsonValue[] | { [key: string]: JmJsonValue }

export type JmJsonObject = { [key: string]: JmJsonValue }
