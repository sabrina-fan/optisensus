/**
 * Project tracks -> resolved items: visual tracks one each, caption tracks one text item per cue ("<track id>#<n>"),
 * every default filled in, in drawing order. Shared by resolve.
 */
import type { CaptionTrack, Focus, Material, MotionSpec, ResolvedItem, ResolvedMotion, VisualTrack } from '../types';
import type { Timeline } from './spans';
import { type TrackWords } from './words';
export interface ItemCtx {
    tl: Timeline;
    materials: ReadonlyMap<string, Material>;
    fps: number;
    /** The canvas' size: a window's corner radii are resolved against it (presets/window.ts). */
    canvas: {
        width: number;
        height: number;
    };
    src: (m: Material | undefined) => string;
    /** Ids of the font materials, quoted where a style names them. */
    fonts: ReadonlySet<string>;
    /** The words of every audio track that has them (timeline/words.ts), for phrase spans and captions that follow them. */
    words: readonly TrackWords[];
}
/** An item's shadow when it gives only some values, as fractions of the canvas' smaller side. */
export declare const ITEM_SHADOW_DEFAULTS: {
    readonly blur: 0.02;
    readonly x: 0.006;
    readonly y: 0.01;
};
export declare const resolveMotion: (m: MotionSpec | undefined, phase: "enter" | "exit", fps: number) => ResolvedMotion;
/** A focus other than the middle (types.ts Focus); the middle is the default and is not written. */
export declare const focusOf: (f: Focus | undefined) => {
    focus?: Focus;
};
/** Items in drawing order (z, then file order, then cue order); the resolved z is the rank, 0 = farthest. */
export declare const resolveItems: (ctx: ItemCtx, tracks: readonly (VisualTrack | CaptionTrack | {
    type: "audio";
})[]) => ResolvedItem[];
