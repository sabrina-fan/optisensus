/** Deterministic, DOM-free helpers for measured replication scenes. All times are frames, not wall time. */
import type { Ease } from '../types';
export type Point = readonly [number, number];
export type Box = readonly [number, number, number, number];
/** Canvas/SVG affine transform: x' = ax + cy + e, y' = bx + dy + f. */
export type Viewport = readonly [number, number, number, number, number, number];
export interface TypingSpec {
    text: string;
    start: number;
    /** Final source frame; includes pauses. Give exactly one of end or frames. */
    end?: number;
    /** Active typing frames; pauses add to this duration. */
    frames?: number;
    pauses?: readonly {
        after: number;
        frames: number;
    }[];
    /** Measured cursor positions, including the empty prefix: grapheme count + 1 points. Supports wrapping/kerning. */
    cursorStops?: readonly Point[];
    /** Measured advances, one per grapheme. For kerning, use differences of measured prefix widths. */
    advances?: readonly number[];
    origin?: Point;
    lineHeight?: number;
    /** Half of the cursor blink cycle. The first half is visible. */
    blinkFrames?: number;
    hideWhenDone?: boolean;
}
/** Compile once with the intended font/layout; serialize this plan for identical browser playback. */
export interface TypingPlan {
    graphemes: string[];
    reveals: number[];
    cursors: Point[];
    start: number;
    end: number;
    blinkFrames: number;
    hideWhenDone: boolean;
}
export declare const compileTyping: (spec: TypingSpec) => TypingPlan;
export interface TypingState {
    text: string;
    count: number;
    done: boolean;
    cursor: {
        x: number;
        y: number;
        visible: boolean;
    };
}
export declare const typingAt: (plan: TypingPlan, frame: number) => TypingState;
export interface OdometerSpec {
    from: number;
    to: number;
    start: number;
    /** Travel time of each column, not a whole-number count-up. */
    frames: number;
    places?: number;
    /** Delay per column, from least significant to most significant. */
    stagger?: number;
    /** Extra complete turns per column. Zero retains only the required digit travel. */
    turns?: number;
    ease?: Ease;
}
export interface DigitColumn {
    place: number;
    current: number;
    next: number;
    offset: number;
    direction: 1 | -1;
}
/** Each digit has its own travel and fractional vertical offset. Clip each column to a fixed-size cell. */
export declare const odometerAt: (spec: OdometerSpec, frame: number) => {
    columns: DigitColumn[];
    done: boolean;
};
export interface SceneClockSpec {
    fps: number;
    /** Source frame at local time zero, supplied by the final filled timeline rather than guessed reference seconds. */
    sourceStart: number;
    sourceFps?: number;
    sourceFrames?: number;
    speed?: number;
}
/** The scene renderer already clamps early transition exposure to local time zero. Negative input also holds zero. */
export declare const sceneClock: (localSeconds: number, spec: SceneClockSpec) => {
    localFrame: number;
    sourceFrame: number;
};
export interface MotionKey {
    frame: number;
    value: readonly number[];
    ease?: Ease;
    hold?: boolean;
}
/** Interpolate positions, targets, focus or any other numeric state in one clock. Hold is a step at the next key. */
export declare const keyframeAt: (keys: readonly MotionKey[], frame: number) => number[];
export declare const viewportPoint: (p: Point, view: Viewport) => Point;
/** Axis-aligned extent of all four transformed corners; use viewportPoint for a rotated outline. */
export declare const viewportBox: (box: Box, view: Viewport) => Box;
/** Endpoints follow the same source-space transform as their text/box, including rotation and scale. */
export declare const viewportUnderline: (box: Box, view: Viewport, gap?: number) => readonly [Point, Point];
export interface LayoutBox {
    id: string;
    box: Box;
}
/** Actual measured label/number bounds belong here; this reports conflicts instead of silently shrinking text. */
export declare const layoutConflicts: (items: readonly LayoutBox[], gap?: number) => {
    a: string;
    b: string;
}[];
