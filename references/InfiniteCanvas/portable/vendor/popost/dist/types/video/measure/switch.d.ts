/**
 * Switched transitions: one picture is replaced by the other in one step (no frame is a mix of the two), while each
 * picture is turned, jolted or blurred around the switch (spin, shake, glitch, blur in our presets). Every frame of the
 * span is read against both clean ends: as that end unchanged, moved (a jolt), turned, or blurred. The better reading
 * says which picture the frame shows. A side that shows nothing (a flat colour shaken, or turned under a cover scale,
 * is the same flat colour) adds nothing; when neither side shows anything, the switch is what the eye sees: a cut.
 */
import type { Thumbs } from './pixels';
import type { Signals } from './signals';
export type Reading = {
    kind: 'same';
} | {
    kind: 'turned';
    deg: number;
} | {
    kind: 'moved';
    dx: number;
    dy: number;
    scale: number;
} | {
    kind: 'blurred';
} | {
    kind: 'veiled';
    via: 'black' | 'white';
    opacity: number;
} | {
    kind: 'other';
};
export interface SwitchReading {
    /** First frame of the new picture. */
    at: number;
    /** Largest turn of a frame against its end, degrees. */
    turn: number;
    /** Frames read as a moved end: shift in fractions of the frame, scale. */
    moved: Array<{
        side: -1 | 1;
        frame: number;
        dx: number;
        dy: number;
        scale: number;
    }>;
    blurred: number;
    /** Frames that no reading explains. */
    other: number;
    /** Times the picture went back to the old one after showing the new one. */
    backs: number;
    /** The clean ends the frames were read against, and each frame's reading (for inspection and tests). */
    refs: [number, number];
    frames: Array<{
        frame: number;
        side: -1 | 1;
        reading: string;
        read: Reading;
        old: Reading;
        next: Reading;
    }>;
    /** The largest step of the span: where a one-sided transition cuts. */
    cut: number;
}
/** Mixed: A + alpha (B - A) with alpha well inside 0..1, a small residual, and the detail a mix keeps. */
export declare const isMix: (sg: Signals, a: number, b: number, m: number) => boolean;
/**
 * Reads a span as a switch: the largest step carries at least half of the change and no frame is a mix. Undefined
 * when the span is not one. lo and hi bound how far the sides may be followed (the neighbouring boundaries).
 */
export declare const readSwitch: (t: Thumbs, sg: Signals, start: number, end: number, lo?: number, hi?: number) => SwitchReading | undefined;
/**
 * Vertical travel against horizontal under which jolts are a glitch. The presets (presets/transition.ts) define the
 * difference: a glitch offsets the picture sideways only (its vertical offset is 0 on every frame), a shake also moves
 * it up or down by (hash - 0.5) of its amplitude, 0.33 of its sideways offset on average (0.07 to 0.70 by frame). Each
 * frame adds 0.002 of the frame to the vertical allowance: the fit's noise on a small thumbnail.
 */
export declare const GLITCH_VERTICAL = 0.12;
/**
 * Shake or glitch, from both things the presets fix: a shake moves the picture up and down too (GLITCH_VERTICAL) and
 * flips its sideways direction on every frame (the sign is the frame's parity); a glitch moves it sideways only, with
 * signs that keep as often as they flip. Little vertical travel is a glitch unless every pair of neighbouring frames
 * (two or more) flips.
 */
export declare const joltKind: (moved: ReadonlyArray<{
    dx: number;
    dy: number;
    frame?: number;
    side?: number;
}>) => "shake" | "glitch";
export interface SwitchKind {
    kind: 'spin' | 'shake' | 'glitch' | 'blur' | 'cut' | 'zoom' | 'whip' | 'fade' | 'flash';
    confidence: number;
    takeover: number;
    via?: 'black' | 'white';
    direction?: 'left' | 'right' | 'up' | 'down';
}
/**
 * One-sided: the frames on one side of the switch are their end at rest, the other side's show it under an effect
 * (types.ts header: 'after' settles the new shot out of the effect, 'before' takes the old one into it). The effect
 * fades in or out, so its weakest frames, farthest from the switch, may be unexplained; between the first explained
 * frame and the switch at most a quarter may be.
 */
export declare const oneSidedKind: (r: SwitchReading) => SwitchKind | undefined;
/** The kind of a switched span, or undefined when it is not one or too many frames show something else. */
export declare const switchKind: (t: Thumbs, sg: Signals, start: number, end: number, lo?: number, hi?: number, read?: SwitchReading | null) => SwitchKind | undefined;
