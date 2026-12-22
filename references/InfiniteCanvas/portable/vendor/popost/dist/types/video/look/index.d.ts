/**
 * Pictures of a video for whoever looks at them, now usually the agent that writes the fill and the scenes: three
 * frames of every shot and a sheet with the three side by side (and of a render's transitions, a sheet of each), or
 * the frames at given moments. With a second video,
 * each picture is the first video's frame beside the other's frame at the same share of its length, labelled A and B,
 * so that a re-creation can be held against its reference although their lengths differ (or beside the other's frame
 * at a moment of its own, the matching moment compare names). Frames come from
 * one exact source-frame extraction per video; ffmpeg joins them. Prints nothing: the caller reports the files.
 */
import type { Runtime } from '../../runtime';
import { type PictureUnit } from '../render/units';
import type { Box } from '../types';
export type Part = 'a' | 'b' | 'c';
/**
 * One frame to show: the file name it gets (without extension) and where it is in the first video; against: the
 * other video's frame to show beside it, when it is not the one at the same share of its length. transition: the frame
 * is one of a transition's (into the shot of that number), put on a sheet with the others of it.
 */
export interface LookMoment {
    name: string;
    frame: number;
    shot?: number;
    transition?: number;
    part?: Part;
    against?: number;
    window?: string;
    crop?: Box;
}
export interface LookPicture {
    file: string;
    /** The frame of the first video, and its time in seconds. */
    frame: number;
    second: number;
    /** The shot (from 1) and which of its three frames, for a shot's pictures; the transition into a shot, for a transition's. */
    shot?: number;
    transition?: number;
    part?: Part;
    /** With a second video: its frame at the same share of its length (B, on the right). */
    against?: {
        frame: number;
        second: number;
    };
    /** A window of a render that shows a person (render/window-units.ts): the frame cropped to its box. */
    window?: string;
}
/** A sheet of a shot's three pictures (shot-NN.jpg), of a transition's (transition-NN.jpg, NN the shot it leads into), or of a window's moments (window-<id>.jpg). */
export interface LookSheet {
    file: string;
    shot?: number;
    transition?: number;
    window?: string;
    pictures: string[];
}
export interface LookResult {
    pictures: LookPicture[];
    sheets: LookSheet[];
}
export interface LookOptions {
    video: string;
    outDir: string;
    moments: LookMoment[];
    /** Shown beside every frame, at the same share of its length. */
    against?: string;
    /** Width of one frame in pixels. Default 480. */
    width?: number;
}
/**
 * Three moments of every shot (frames start .. end-1), at the times the plan step looks at: a quarter, a half and three
 * quarters of the way through, away from the transitions at its two ends. Named shot-NN-a, -b, -c (NN from 01).
 */
export declare const shotMoments: (shots: readonly {
    start: number;
    end: number;
}[]) => LookMoment[];
/**
 * The frames of shots and transitions of a render (render/units.ts): three of every shot, named shot-NN-a/-b/-c as
 * shotMoments names them, and the first, middle and last of every transition, transition-NN-a/-b/-c (NN the shot it
 * leads into), so that each gets a sheet.
 */
export declare const unitMoments: (units: readonly Pick<PictureUnit, "kind" | "n" | "from" | "to" | "id" | "at" | "boxes">[]) => LookMoment[];
/** The frames at these seconds of a video of `frames` frames at `fps`, named at-01, at-02 … in the order given. */
export declare const secondMoments: (seconds: readonly number[], fps: number, frames: number) => LookMoment[];
/** drawbox filters that write a white letter on a dark square in the top left corner of a picture `height` high. */
export declare const labelFilter: (letter: "A" | "B", height: number) => string;
/** Writes one JPEG per moment into outDir (a pair with `against`), a sheet for every shot that has all three frames, and one for every transition. */
export declare const lookAt: (rt: Runtime, o: LookOptions) => Promise<LookResult>;
