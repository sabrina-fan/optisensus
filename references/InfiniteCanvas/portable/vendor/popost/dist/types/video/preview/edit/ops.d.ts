import type { Problem } from '../../types';
export type PathKey = string | number;
export type EditPath = readonly PathKey[];
/**
 * set:    the value at path: an object's field (new or existing), or an existing entry of an array.
 * insert: path ends in an index of an array; the value goes in before that entry (index = length appends).
 * remove: an array's entry (the entries after it move up) or an object's field.
 * move:   path ends in an index of an array; the entry moves to index "to" of the same array (the order of tracks).
 */
export type EditOp = {
    op: 'set';
    path: EditPath;
    value: unknown;
} | {
    op: 'insert';
    path: EditPath;
    value: unknown;
} | {
    op: 'remove';
    path: EditPath;
} | {
    op: 'move';
    path: EditPath;
    to: number;
};
export declare const OP_KINDS: readonly ["set", "insert", "remove", "move"];
export type OpKind = (typeof OP_KINDS)[number];
type Json = unknown;
/** ["tracks", 2, "box"] from "tracks[2].box"; undefined when the text is not a path in that form. */
export declare const parsePath: (text: string) => PathKey[] | undefined;
/** The operation in a request body, or a problem that says what is wrong with it. */
export declare const readOp: (body: unknown) => {
    op: EditOp;
} | {
    problem: Problem;
};
/** The JSON after the operation, or the problem with its path. The input is not changed. */
export declare const applyOp: (json: Json, op: EditOp) => {
    json: Json;
} | {
    problem: Problem;
};
/** The value at path, or undefined. */
export declare const valueAt: (json: Json, path: EditPath) => Json;
/**
 * A name for what an operation touched, for the status line: an entry of tracks, segments or materials by its id
 * ("title.box" for tracks[2].box), anything else by its path.
 */
export declare const labelOf: (json: Json, path: EditPath) => string;
/** The label of an operation: for an insert, the id of the inserted entry when it has one. */
export declare const opLabel: (before: Json, after: Json, op: EditOp) => string;
export {};
