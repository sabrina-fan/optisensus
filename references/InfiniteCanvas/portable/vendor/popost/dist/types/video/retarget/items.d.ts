import type { Box, Focus, MotionSpec, Problem, Resample, Subject, Track, WindowMove } from '../types';
interface ItemTiming {
    /** Visible interval as fractions of this shot, so a spoken fill can change its length. */
    span?: [number, number];
    enter?: MotionSpec;
    exit?: MotionSpec;
}
/**
 * fit: 'cover' fills the box and crops (default), 'contain' shows it whole. focus: which part of the picture the box
 * keeps (types.ts Focus). radius: a fraction of the box's smaller side. in: the clip's first frame. resample: how a
 * clip of another frame rate than the canvas's gets its frames (types.ts FootageSpec). moves: the window changes place,
 * size and outline while it is on screen (types.ts WindowMove), its frames counted from the item's first frame.
 * "in": "continue": the window plays the clip on from where the shot before stopped it, as its footage or in an item of
 * its own (one take over a run of shots). show: false: the clip is heard and not drawn (a shot that shows something
 * else while the take's voice runs on).
 */
export type ShotItem = ItemTiming & ({
    video: string;
    box: Box;
    fit?: 'cover' | 'contain';
    focus?: Focus;
    radius?: number;
    mask?: 'ellipse';
    in?: number | 'continue';
    speed?: number;
    audio?: false | number;
    resample?: Resample;
    subject?: Subject;
    moves?: WindowMove[];
    show?: false;
} | {
    image: string;
    box: Box;
    fit?: 'cover' | 'contain';
    focus?: Focus;
    radius?: number;
    mask?: 'ellipse';
    subject?: Subject;
    moves?: WindowMove[];
});
export declare const footageAudioProblems: (value: unknown, at: string) => Problem[];
/** A subject of a fill's clip or picture as video.json takes it (types.ts Subject). */
export declare const subjectProblems: (v: unknown, at: string) => Problem[];
/**
 * focus and resample of a fill's clip or picture, the values video.json takes: focus [x, y] from 0 to 1 (the point of
 * the picture the crop is centred on), resample "nearest" or "interpolate", for a clip only.
 */
export declare const viewValueProblems: (v: Record<string, unknown>, at: string, clip: boolean) => Problem[];
/** The items of a shot of a fill: a list of items, each well formed. */
export declare const shotItemProblems: (shot: Record<string, unknown>, at: string) => Problem[];
/** The clips a shot of a fill plays: its footage and the clips of its items. */
export declare const clipsPlayed: (shot: unknown) => string[];
/** An item with "in": "continue" whose clip the shot before does not play. */
export declare const itemContinueProblems: (shots: readonly unknown[]) => Problem[];
/** The file each item shows, with its kind. */
export declare const itemFile: (item: ShotItem) => {
    file: string;
    kind: "video" | "image";
};
/** At least one frame, bounded by the shot; used by both the fill and the source-length check. */
export declare const itemSpan: (frames: number, span?: [number, number]) => [number, number];
/** The tracks of a shot's items, during its segment: "<segment>-video-1", "<segment>-image-2", in the order given (later is nearer). */
export declare const itemTracks: (segment: string, items: readonly ShotItem[], use: (file: string, kind: "video" | "image") => string, frames?: number, spans?: ReadonlyMap<number, [number, number]>, playsOn?: ReadonlySet<number>) => Track[];
export {};
