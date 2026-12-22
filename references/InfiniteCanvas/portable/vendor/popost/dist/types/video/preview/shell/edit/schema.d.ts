/**
 * Reading the JSON schemas of GET /api/schema (made on the server from the zod schema the check uses), so the form
 * takes its allowed values and ranges from the schema instead of a copy of it.
 */
import type { SchemaName } from '../../edit/routes';
export interface JsonSchema {
    type?: string;
    enum?: unknown[];
    const?: unknown;
    minimum?: number;
    maximum?: number;
    exclusiveMinimum?: number;
    exclusiveMaximum?: number;
    properties?: Record<string, JsonSchema>;
    anyOf?: JsonSchema[];
    prefixItems?: JsonSchema[];
    items?: JsonSchema | false;
}
export type Schemas = Record<SchemaName, JsonSchema>;
/** The schema of a field under s: prop(s, 'style', 'size'). */
export declare const prop: (s: JsonSchema | undefined, ...keys: string[]) => JsonSchema | undefined;
/** The allowed values of a field (an enum, or the enum branch of a union). */
export declare const choices: (s: JsonSchema | undefined) => string[];
export interface Range {
    min?: number;
    max?: number;
    integer: boolean;
}
export declare const rangeOf: (s: JsonSchema | undefined) => Range;
export declare const fetchSchemas: () => Promise<Schemas | null>;
