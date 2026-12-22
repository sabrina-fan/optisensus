import type { Problem } from '../types';
/** true: the words describe an object moved the way an editor moves a layer. */
export declare const readsAsLayerMove: (text: string) => boolean;
/** The first thing a prompt asks to have drawn into the picture, or undefined. */
export declare const drawnInAsked: (prompt: string) => string | undefined;
/** The warnings the prompts of a list of requests earn. */
export declare const promptAdvice: (requests: unknown) => Problem[];
/** A layer of a reference shot as its reading wrote it (template elements): the fields with words. */
interface ReadLayer {
    kind?: unknown;
    content?: unknown;
    moves?: unknown;
    look?: unknown;
}
export interface ReadShot {
    layout?: unknown;
    job?: unknown;
    design?: readonly ReadLayer[];
    content?: readonly ReadLayer[];
}
/** true: the reading of a reference shot describes an object moved the way an editor moves a layer. */
export declare const shotReadsAsLayerMove: (shot: ReadShot | undefined) => boolean;
/**
 * A reference shot read as a layer move that the fill builds from a generated clip. shots: the reading of each
 * template shot; generated(k): the fill shows a generated clip in shot k (its file has a materials receipt).
 */
export declare const layerMoveFillProblems: (shots: readonly (ReadShot | undefined)[], footage: readonly (string | undefined)[], generated: (file: string) => boolean) => Problem[];
export {};
