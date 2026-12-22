/**
 * A window that moves: the box and the corner radii of a picture or video item as a pure function of the frame
 * (types.ts WindowMove; the header has the frames). Shared by resolve, the page runtime, the build step (how large to
 * extract footage), the checks and the tests, so that every one of them sees the same box on the same frame.
 */
import type { Box, Canvas, Ease, ResolvedWindowMove, WindowMove } from '../types';
/** The outline of a window as it is written: its box, its radius (a fraction of the box's smaller side) and its mask. */
export interface WindowOutline {
    box: Box;
    radius: number;
    ellipse: boolean;
}
/**
 * A window on one frame: its box, its corner radii as fractions of the canvas' width and of its height, and how much
 * of its border it wears, 0..1: all of it where it rests as a window, none where it is the full frame (a picture that
 * fills the canvas has no ring), and in between while it travels from one to the other.
 */
export interface WindowState {
    box: Box;
    corner: [number, number];
    ring: number;
}
/** A box that covers the whole canvas: the full frame. */
export declare const isFullFrame: (b: Box) => boolean;
export declare const WINDOW_EASE: Ease;
/**
 * The corner radii of an outline, [x, y] in fractions of the canvas' width and height: an ellipse has half its box
 * each way, a rounded rectangle the same length on screen both ways (radius times the box's smaller side, in pixels).
 */
export declare const cornerOf: (o: WindowOutline, canvas: Pick<Canvas, "width" | "height">) => [number, number];
/** The outline a move ends in: what it leaves out stays, "radius" alone is a rounded rectangle, a mask is said by name. */
export declare const outlineAfter: (before: WindowOutline, m: Pick<WindowMove, "box" | "radius" | "mask">) => WindowOutline;
/**
 * The moves of an item in absolute frames, each with the state before it and its own. start: the item's first frame;
 * segmentStart: the first frame of a segment by id (a move that names one counts from it; unknown: the item's start).
 */
export declare const resolveMoves: (first: WindowOutline, moves: readonly WindowMove[], start: number, canvas: Pick<Canvas, "width" | "height">, segmentStart: (id: string) => number | undefined) => ResolvedWindowMove[];
/** What the page and the checks need of an item to place its window: ResolvedItem and a check's Window both have it. */
export interface Moving {
    box: Box;
    moves?: readonly ResolvedWindowMove[];
}
/** The box of a window on frame n: its own when it has no moves. */
export declare const boxAt: (w: Moving, n: number) => Box;
/** The box and corner radii of a moving window on frame n; undefined for a window without moves (its static CSS stands). */
export declare const windowAt: (w: Moving, n: number) => WindowState | undefined;
/** Every box the window rests in: its own, then the one each move ends in (a box under way lies between two of them). */
export declare const restBoxes: (w: Moving) => Box[];
/**
 * The frames worth a look where a window moves, inside start .. end-1: the first, middle and last frame of each move,
 * and the frame before it starts.
 */
export declare const moveFrames: (w: Moving, start: number, end: number) => number[];
/**
 * The box a window rests in longest, as it is written (before resolve): its own up to its first move, then each
 * move's until the next. length: the item's frames, when known; without it the last rest counts as the longest, which
 * is where the window ends up. Moves that count from a segment are left out (their frames are not the item's).
 */
export declare const mainBox: (box: Box, moves: readonly WindowMove[] | undefined, length?: number) => Box;
