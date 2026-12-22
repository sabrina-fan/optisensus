/**
 * Pure helpers of edit mode: what in video.json a selection points at (the SOURCE, not the resolved timeline), the
 * paths of its fields, frames of a span and back, snapping, and the entries that adding and duplicating insert.
 * No DOM, so they can be tested in Node.
 */
import type { EditOp, EditPath } from '../../edit/ops';
import type { PreviewState } from '../../protocol';
import type { Resolved, ResolvedSegment } from '../../../types';
import { type Selection } from '../model';
export type Obj = Record<string, unknown>;
export type Path = (string | number)[];
export type { EditOp, EditPath };
export declare const isObj: (v: unknown) => v is Obj;
/** A track (visual, caption or audio), one cue of a caption track, or a segment, with its index in video.json. */
export type Target = {
    kind: 'track';
    index: number;
    track: Obj;
} | {
    kind: 'cue';
    index: number;
    cue: number;
    track: Obj;
} | {
    kind: 'segment';
    index: number;
    segment: Obj;
};
export declare const tracksOf: (s: PreviewState) => Obj[];
export declare const segmentsOf: (s: PreviewState) => Obj[];
export declare const materialsOf: (s: PreviewState, kinds: readonly string[]) => string[];
export declare const targetOf: (s: PreviewState, sel: Selection | null) => Target | undefined;
export declare const basePath: (t: Target) => Path;
/** Where the frames of the target are: its "during" (a cue's own), or undefined (a segment; an audio track without one). */
export declare const spanPath: (t: Target) => Path | undefined;
/** Where the box of the target is (a cue's box is its track's). */
export declare const boxPath: (t: Target) => Path | undefined;
export declare const valueAt: (root: unknown, path: readonly (string | number)[]) => unknown;
/** The box of a target as four numbers, or undefined. */
export declare const boxOf: (s: PreviewState, t: Target) => [number, number, number, number] | undefined;
/**
 * The operation that gives path this value: set where the parent exists; otherwise set the nearest missing object
 * with the rest of the path inside it. undefined removes the field (nothing to do when it is absent).
 */
export declare const opFor: (root: unknown, path: Path, value: unknown) => EditOp | undefined;
/** A span placed in a segment, as absolute frames start .. end-1 before clamping; undefined for a phrase span. */
export declare const rawSpan: (r: Resolved, span: unknown) => {
    start: number;
    end: number;
    segment: ResolvedSegment;
} | undefined;
/**
 * The span for frames start .. end-1: in its own segment while the start stays inside it, else in the segment the
 * start falls in (so a bar dragged into the next shot belongs to that shot).
 */
export declare const spanFor: (r: Resolved, span: Obj, start: number, end: number) => Obj;
export type SnapKind = 'frame' | 'playhead' | 'segment' | 'reference';
export interface SnapTarget {
    frame: number;
    kind: SnapKind;
}
/** What an edge may snap to: the playhead, segment borders, and the reference's measured boundaries (timeline frames). */
export declare const snapTargets: (s: PreviewState, playhead: number, segments?: boolean) => SnapTarget[];
/** Pixels within which an edge snaps. */
export declare const SNAP_PX = 4;
/** The nearest target within SNAP_PX of frame f (pxPerFrame: the lane's scale), else f itself, a whole frame. */
export declare const snapFrame: (f: number, targets: readonly SnapTarget[], pxPerFrame: number) => SnapTarget;
/** The first of base, base-2, base-3, ... that no entry of the list uses. */
export declare const freeId: (taken: readonly Obj[], base: string) => string;
/** A new text track at frame n, in the segment under it: two seconds long (or to the segment's end), centred. */
export declare const newTextTrack: (s: PreviewState, n: number, text: string) => {
    op: EditOp;
    select: Selection;
} | undefined;
/** A copy inserted after the original: a track with a new id and its box moved a little; a cue right after its end. */
export declare const duplicate: (s: PreviewState, t: Target) => {
    op: EditOp;
    select: Selection;
} | undefined;
/** The operation that deletes the target. */
export declare const removal: (t: Target) => EditOp;
/** Fractions rounded to 1e-5 (a fiftieth of a pixel on a 1920-pixel canvas), so the file stays readable. */
export declare const roundBox: (b: readonly number[]) => [number, number, number, number];
