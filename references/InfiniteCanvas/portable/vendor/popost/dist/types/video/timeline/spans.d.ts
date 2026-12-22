/**
 * Segment starts and span arithmetic, shared by check and resolve. All values are integer frames.
 */
import type { Project, Span } from '../types';
export interface Timeline {
    /** S_k: the first frame of segment k. */
    starts: number[];
    lengths: number[];
    /** Length of the video: the sum of the segment lengths. */
    total: number;
    /** Segment id -> index (the first segment with that id). */
    index: ReadonlyMap<string, number>;
}
/** A segment without a valid length counts as 0 frames here; check reports it. */
export declare const timelineOf: (project: Pick<Project, "segments">) => Timeline;
export interface SpanFrames {
    /** Before clamping to the video. */
    rawStart: number;
    rawEnd: number;
    /** Clamped to 0..total; the item is on screen on start .. end-1. */
    start: number;
    end: number;
}
/** Raw frames clamped to the video. */
export declare const framesOf: (tl: Timeline, rawStart: number, rawEnd: number) => SpanFrames;
/**
 * Absolute frames of a span placed by a segment; undefined when it has no segment or its segment does not exist. It
 * ends at "to", else at the end of the segment "through" names, else at the end of its own segment. A
 * phrase span is placed on the words (timeline/words.ts placeSpan).
 */
export declare const spanFrames: (tl: Timeline, span: Span) => SpanFrames | undefined;
/** The whole video, for an audio track without "during". */
export declare const wholeVideo: (tl: Timeline) => SpanFrames;
