/**
 * What a window or an opening is meant to show, held against what it shows. A use of a picture or clip may say what it
 * is about and where that is in the picture (types.ts Subject, written by whoever looked at its frames); then, for
 * every window (an image or video item, a base its fit crops) and every opening an overlay leaves over a base
 * (check-opening.ts), at its start, middle and end and wherever the subject's keys fall: a subject cut by the window is
 * an error that names the side, the moment and the "focus" or the box that would hold it; a subject whole but far off
 * the middle or tiny in it is a warning. A use of a file that shows a person of the cast (subject-cast.ts) in a window
 * or under an opening must say where that person is: an error until it does, so that nobody delivers a window
 * nobody looked into. A use that names no subject and shows no one of the cast is left to the agent's judgement.
 */
import type { Box, Problem, Project, Resolved, Subject } from '../types';
import { type Window } from '../timeline/clock';
import { type SegmentOpening } from './check-opening';
/** More than this share of the subject's width or height outside what is shown is a cut (its box is drawn by eye). */
export declare const SUBJECT_CUT = 0.1;
/** The subject's middle further from the window's middle than this share of the window's width or height. */
export declare const OFF_MIDDLE = 0.2;
/** A subject narrower and lower than this share of the window is tiny in it. */
export declare const TINY = 0.2;
/** A base whose fit keeps less than this share of its picture's width or height frames it like a window (a 16:9 clip on a 4:5 canvas keeps 70%); a few percent cut off a full-frame clip do not. */
export declare const FRAMED = 0.8;
type Size = {
    width: number;
    height: number;
};
/** The box of a subject at a second of its clip: its box, or its keys with straight lines between them, held at the ends. */
export declare const subjectAt: (s: Subject, seconds: number) => Box;
/** A window with what the project says it is about and what the tools know of what it shows. */
export interface SubjectWindow {
    window: Window;
    /** Its place in video.json, and its name in a sentence. */
    at: string;
    who: string;
    subject?: Subject;
    /** The cast roles its file shows (subject-cast.ts): [] when a record says it shows no one, absent when no record says. */
    cast?: string[];
    /**
     * A clip no record speaks of that may show someone who speaks (subject-cast.ts heardOf, or the reference speaking on
     * camera in its shot): why, in a few words. Its window must say whether it shows a person.
     */
    voice?: string;
    /** Whether it shows a person: the subject says so, or its file shows one of the cast. */
    person: boolean;
    /** A base seen through the opening its overlay leaves. */
    opening?: SegmentOpening;
    /** A window: an item, a base its fit crops by more than 1 - FRAMED, or a base under an opening. A base that fills the canvas is none. */
    framed: boolean;
    size?: Size;
}
/**
 * Every window of the timeline with its subject, its cast and its opening. sizes: by window id; cast: by file, for the
 * files a record speaks of; voices: why a clip no record speaks of may show someone speaking, by window id.
 */
export declare const subjectWindows: (project: Project, r: Resolved, openings: ReadonlyMap<number, SegmentOpening>, sizes: ReadonlyMap<string, Size>, cast: ReadonlyMap<string, string[]>, voices?: ReadonlyMap<string, string>) => SubjectWindow[];
/** A window that must say more of what it shows before the video is delivered (render/window-units.ts). */
export declare const unplacedWindow: (sw: SubjectWindow) => boolean;
/** The second of its clip a window shows at frame n (a picture: 0). */
export declare const clipSecond: (r: Resolved, w: Window, n: number) => number;
/**
 * The moments a window is looked at: its start, a quarter, the middle, three quarters and its last frame, its
 * subject's keys, and where the window itself moves: before each move, at its start, its middle and its end.
 */
export declare const windowFrames: (r: Resolved, w: Window, s?: Subject) => number[];
/**
 * The problems of the subjects of a timeline's windows (subjectWindows). typed: the project directory as the user
 * typed it, for the commands in the fixes. Windows that show the same file with the same subject and come to the same
 * finding share one problem (a window drawn frame by frame as items, say).
 */
export declare const subjectProblems: (r: Resolved, windows: readonly SubjectWindow[], typed: string) => Problem[];
export {};
