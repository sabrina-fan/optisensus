export type SchemaIssue = {
  readonly path: string
  readonly message: string
}

export type SchemaSpec =
  | {
      readonly type: 'string'
      readonly minLength?: number
      readonly maxLength?: number
      readonly pattern?: RegExp
    }
  | {
      readonly type: 'number'
      readonly integer?: boolean
      readonly minimum?: number
      readonly maximum?: number
    }
  | { readonly type: 'boolean' }
  | { readonly type: 'literal'; readonly value: string | number | boolean }
  | { readonly type: 'enum'; readonly values: readonly string[] }
  | {
      readonly type: 'array'
      readonly items: SchemaSpec
      readonly minItems?: number
      readonly maxItems?: number
    }
  | {
      readonly type: 'object'
      readonly properties: Readonly<Record<string, SchemaSpec>>
      readonly required: readonly string[]
      readonly additionalProperties: boolean
    }

export type Schema<T, Optional extends boolean = false> = {
  readonly spec: SchemaSpec
  readonly isOptional: Optional
  readonly __output?: T
}

export type SchemaValidation<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly SchemaIssue[] }

function schemaOf<T, Optional extends boolean>(spec: SchemaSpec, isOptional: Optional): Schema<T, Optional> {
  return { spec, isOptional } as Schema<T, Optional>
}

export type StringOptions = {
  readonly minLength?: number
  readonly maxLength?: number
  readonly pattern?: RegExp
}

export function string(options: StringOptions = {}): Schema<string, false> {
  return schemaOf<string, false>(
    {
      type: 'string',
      ...(options.minLength === undefined ? {} : { minLength: options.minLength }),
      ...(options.maxLength === undefined ? {} : { maxLength: options.maxLength }),
      ...(options.pattern === undefined ? {} : { pattern: options.pattern }),
    },
    false,
  )
}

export type NumberOptions = {
  readonly integer?: boolean
  readonly minimum?: number
  readonly maximum?: number
}

export function number(options: NumberOptions = {}): Schema<number, false> {
  return schemaOf<number, false>(
    {
      type: 'number',
      ...(options.integer === undefined ? {} : { integer: options.integer }),
      ...(options.minimum === undefined ? {} : { minimum: options.minimum }),
      ...(options.maximum === undefined ? {} : { maximum: options.maximum }),
    },
    false,
  )
}

export function boolean(): Schema<boolean, false> {
  return schemaOf<boolean, false>({ type: 'boolean' }, false)
}

export function literal<const T extends string | number | boolean>(value: T): Schema<T, false> {
  return schemaOf<T, false>({ type: 'literal', value }, false)
}

export function oneOf<const T extends string>(values: readonly T[]): Schema<T, false> {
  if (values.length === 0) throw new RangeError('oneOf 至少需要一个取值')
  return schemaOf<T, false>({ type: 'enum', values: [...values] }, false)
}

export type ArrayOptions = {
  readonly minItems?: number
  readonly maxItems?: number
}

export function array<T>(items: Schema<T, false>, options: ArrayOptions = {}): Schema<T[], false> {
  return schemaOf<T[], false>(
    {
      type: 'array',
      items: items.spec,
      ...(options.minItems === undefined ? {} : { minItems: options.minItems }),
      ...(options.maxItems === undefined ? {} : { maxItems: options.maxItems }),
    },
    false,
  )
}

export function optional<T>(schema: Schema<T, false>): Schema<T, true> {
  return { spec: schema.spec, isOptional: true }
}

export type AnySchema = Schema<unknown, boolean>

type SchemaOutput<S> = S extends Schema<infer T, boolean> ? T : never

type OptionalKeys<P extends Record<string, AnySchema>> = {
  [K in keyof P]: P[K] extends Schema<unknown, true> ? K : never
}[keyof P]

type RequiredKeys<P extends Record<string, AnySchema>> = Exclude<keyof P, OptionalKeys<P>>

export type ObjectOutput<P extends Record<string, AnySchema>> = {
  [K in RequiredKeys<P>]: SchemaOutput<P[K]>
} & {
  [K in OptionalKeys<P>]?: SchemaOutput<P[K]>
}

export type ObjectOptions = {
  readonly additionalProperties?: boolean
}

export function object<const P extends Record<string, AnySchema>>(
  properties: P,
  options: ObjectOptions = {},
): Schema<ObjectOutput<P>, false> {
  const specProperties: Record<string, SchemaSpec> = {}
  const required: string[] = []
  for (const [name, property] of Object.entries(properties)) {
    specProperties[name] = property.spec
    if (!property.isOptional) required.push(name)
  }
  return schemaOf<ObjectOutput<P>, false>(
    {
      type: 'object',
      properties: specProperties,
      required,
      additionalProperties: options.additionalProperties ?? false,
    },
    false,
  )
}
