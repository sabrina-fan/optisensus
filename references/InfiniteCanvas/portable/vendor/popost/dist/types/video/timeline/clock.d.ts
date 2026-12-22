/**
 * The clock an overlay is given on every frame (types.ts FootageClock): which source frame of its base is on screen,
 * the exact source position, and where the whole source picture lies on the canvas after its fit, focus and camera.
 * DOM-free and pure: the page runtime calls it with the frame number, and the tests compute the same values.
 */
import type { Box, Focus, FootageClock, Resolved, ResolvedPlay, ResolvedWindowMove } from '../types';
type Rect = [number, number, number, number];
/**
 * Where a picture of w x h pixels lies in a box of W x H under fit and focus: scaled to cover the box or to fit inside
 * it (CSS object-fit), then moved so that the point focus of the picture (types.ts Focus) is at the middle of the box,
 * clamped at the picture's edges.
 */
export declare const fitRect: (w: number, h: number, W: number, H: number, fit: "cover" | "contain", focus?: Focus) => Rect;
/**
 * The CSS object-position, as fractions of the room left over on each side, that draws a picture of w x h in a box of
 * W x H where fitRect puts it (the page writes it as percentages). A side with no room left over takes 0.5.
 */
export declare const objectPosition: (w: number, h: number, W: number, H: number, fit: "cover" | "contain", focus: Focus) => [number, number];
/** The share of a picture's width and height a cover crop keeps in a box, and how much it cuts on each side (fractions of the picture). */
export declare const coverCut: (w: number, h: number, W: number, H: number, focus?: Focus) => {
    kept: [number, number];
    left: number;
    right: number;
    top: number;
    bottom: number;
};
/**
 * The clock of the overlay of segment k at frame n, or undefined when its base is not a picture or footage. size: the
 * picture's own size, which the page reads from the decoded picture of a picture base; footage brings its own (resolve
 * writes it), and the canvas stands in when neither is known.
 */
export declare const footageClock: (r: Resolved, k: number, n: number, size?: {
    width: number;
    height: number;
}) => FootageClock | undefined;
/** What is shown in a window: the box on the canvas, how the picture fills it, its file and its play (a clip). */
export interface Window {
    id: string;
    /** The index of the segment when the window is a segment's base (its box is then the whole canvas). */
    segment?: number;
    box: Box;
    /** The moves of an item's window (ResolvedItem.moves): box is then where it starts, and windowBox where it is on a frame. */
    moves?: ResolvedWindowMove[];
    fit: 'cover' | 'contain';
    focus?: Focus;
    src: string;
    play?: ResolvedPlay;
    start: number;
    end: number;
}
/** Where a window is on the canvas on frame n: its box, or the box its moves give that frame (presets/window.ts). */
export declare const windowBox: (w: Pick<Window, "box" | "moves">, n: number) => Box;
/** The window of a video or image track, or of the picture or footage base of a segment, by id; undefined when there is none. */
export declare const windowOf: (r: Resolved, id: string) => Window | undefined;
/** Every window of a timeline: its video and image tracks, then its segments with a picture or footage base. */
export declare const windowsOf: (r: Resolved) => Window[];
export {};
