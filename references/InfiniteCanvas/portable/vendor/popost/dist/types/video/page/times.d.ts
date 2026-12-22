/**
 * The voice's times for a scene: the lines and the words spoken while its segment is on screen, in seconds of the
 * scene's own clock (the time its render(seconds) and its timelines are given). The page puts them in the address of
 * the scene's frame (scenes/x.html#popost-times=<JSON>), so a scene's script can read them as it runs, before its first
 * frame: assets/video/times.js gives them as popostTimes.line(2) or popostTimes.word('price'). When the narration is
 * spoken again the times change, and what a scene brings on at a line moves with it. A video without a voice gives the
 * times of its caption lines; a segment in which nothing is said gets nothing. In a project timed by speech the lines
 * clips say come too, by their beats (popostTimes.beat(9)). A scene written for another length ("planned") gets them
 * on its own clock, as it runs.
 */
import type { Resolved, ResolvedSegment } from '../types';
export interface SceneTimes {
    /** The scene's clock at the end of its segment: the length of the shot when the scene starts with it. */
    seconds: number;
    /** Every line that starts in the segment, in order: the voice's lines, or the caption lines without a voice. */
    lines: {
        at: number;
        end: number;
    }[];
    /** Every spoken word (a speaker's token) that starts in the segment, in order. */
    words: {
        text: string;
        at: number;
        end: number;
    }[];
    /** In a project timed by speech: every line a clip says that starts in the segment, by its beat. */
    beats?: {
        beat: number;
        at: number;
        end: number;
    }[];
}
/** What precedes the JSON in the address of a scene's frame. */
export declare const TIMES_KEY = "popost-times=";
/** Seconds a scene base or an overlay adds to its segment's time (its "offset"). */
export declare const sceneOffset: (seg: ResolvedSegment) => number;
/** How fast a scene's clock runs against the video's ("planned"); undefined: as fast. */
export declare const sceneRate: (seg: ResolvedSegment) => number | undefined;
/** The scene's clock at frame n of the video: seconds from its segment's start, at its rate, plus its offset. */
export declare const sceneSeconds: (seg: ResolvedSegment, n: number, fps: number) => number;
export declare const sceneTimes: (r: Resolved, seg: ResolvedSegment) => SceneTimes | undefined;
/** The address of a scene's frame: its file, and its times when there are any. */
export declare const sceneAddress: (r: Resolved, seg: ResolvedSegment, src: string) => string;
/** The scene's file without the times: how reports and messages name it. */
export declare const sceneFileOf: (address: string) => string;
