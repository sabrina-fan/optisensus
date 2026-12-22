import type { Runtime } from '../../runtime';
import type { Box, Project, Resolved } from '../types';
/** A moment of a segment: the share of the canvas where its footage shows, and the box round the largest part that does (fractions of the canvas; absent when nothing shows). */
export interface OpeningAt {
    frame: number;
    share: number;
    box?: Box;
}
/** What was measured of one segment's overlay; error: why some moments could not be measured (they are left out). */
export interface Openings {
    at: OpeningAt[];
    error?: string;
}
/** Footage seen through at least this share (0..1) of a pixel counts as shown there: a tint does not close it, a panel does. */
export declare const SEE = 0.35;
/** A box at least this share of the canvas's width and height is the whole canvas: marks over full-frame footage. */
export declare const FULL = 0.97;
/** Whether an overlay frames its footage at some moment measured: the footage shows in less than the whole canvas. */
export declare const isOpening: (at: readonly OpeningAt[]) => boolean;
/**
 * count moments of segment k spread over the part of it no transition covers (its frames when transitions take all of
 * it): the middle of each of count equal parts.
 */
export declare const openingMoments: (r: Resolved, k: number, count?: number) => number[];
/** The box round the largest 4-connected part of the mask (width x height), and the share of the mask that is set. */
export declare const largestPart: (mask: Uint8Array, width: number, height: number) => {
    share: number;
    box?: Box;
};
/** Where the footage shows through, from the two screenshots over the two grounds: what differs by at least SEE of the grounds' difference. */
export declare const seenThrough: (a: Uint8Array, b: Uint8Array) => {
    share: number;
    box?: Box;
} | undefined;
/** A hash of a scene and every file of the project it links to, followed through its HTML, CSS and scripts. */
export declare const sceneFilesHash: (rt: Runtime, root: string, scene: string) => Promise<string>;
/**
 * The openings of the overlays of the segments asked for (index -> frames of the video), measured where the cache has
 * no answer. projectDir: as the user typed it. browser false: the cache only (preflight --no-browser); what it lacks
 * is left out, with error saying so. A segment that is not a picture or footage base with an overlay is left out.
 */
export declare const measureOpenings: (rt: Runtime, projectDir: string, project: Project, r: Resolved, wants: ReadonlyMap<number, readonly number[]>, o?: {
    browser?: boolean;
}) => Promise<Map<number, Openings>>;
