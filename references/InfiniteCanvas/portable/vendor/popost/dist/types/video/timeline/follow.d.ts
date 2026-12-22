/**
 * Lengths that follow speech and footage that plays on, turned into plain numbers before check and resolve. A segment
 * with "follow" (types.ts Follow) lasts from where its clip starts in it to the end of the clip's speech, or of the
 * line "until" names, and a tail of air: never into the next line or any other word, never past the clip. With "from"
 * the clip starts in it at a line: at that line's first word less a short lead, never inside the words before it, so
 * a use that plays some lines of a longer take names them and no source frame is computed by hand. A segment base with
 * "in": "continue" starts at the source frame where the segment before stopped showing the same clip, whatever that
 * segment's length. A window does the same ("continues": true on a video track, an item's "in": "continue" in a fill):
 * it starts where the segment before stopped showing or sounding the same clip, as its footage or in a window, so one
 * take plays through the cuts of a run of shots without a source frame skipped or shown twice, whatever is drawn
 * around it. All are worked out in segment order, so a run of segments over one clip, each to the end of one of
 * its lines, cuts at the clip's own pauses. Then what is placed on a line of speech gets its frames (timeline/lines.ts).
 * Pure: what each clip says is read by project/said.ts. A project with none of these is returned as it is, the same
 * object, so a project with fixed lengths builds exactly as before.
 */
import type { FootageInfo, Problem, Project } from '../types';
/** The tail of air after the last word when "follow" gives none, in seconds of the video. */
export declare const FOLLOW_TAIL_SECONDS = 0.2;
export declare const followTail: (fps: number) => number;
/** The air kept before the first word of the line "from" names, in seconds of the clip. */
export declare const FOLLOW_LEAD_SECONDS = 0.12;
/** One line of a clip's speech receipt, in seconds of the clip: heard there, else the slot it was asked for. */
export interface SaidLine {
    at: number;
    to: number;
    beat?: number;
    text?: string;
}
/**
 * What a clip says: its lines in the receipt's order (null for a line that was not heard), the slots they were asked
 * for (null for a line without one), the words heard in it (seconds of the clip; none when it was not measured), and on
 * what basis the times of "lines" are known.
 */
export interface SaidClip {
    lines: (SaidLine | null)[];
    asked: (SaidLine | null)[];
    words: readonly {
        text: string;
        start: number;
        end: number;
    }[];
    basis: 'measured' | 'asked';
    /** Stretches of heard words that belong to no line (seconds of the clip): a length that ends at a line never runs into them. */
    besides?: readonly (readonly [number, number])[];
}
/** What the clips of a project say, by material id (project/said.ts). A video material not in it has no speech receipt. */
export type SaidTable = Readonly<Record<string, SaidClip>>;
export interface Settled {
    project: Project;
    problems: Problem[];
}
/** Whether anything of the project is timed by speech, so that the build has to read what the clips say. */
export declare const timedBySpeech: (project: Project) => boolean;
/**
 * Every following length and every "continue" of a project as plain numbers. footage: what the build read from each
 * video material's file (its rate and length); said: what each clip says (project/said.ts). A segment that cannot be
 * settled keeps what it has (a following segment without "frames" gets 1) and an error says why; a length that
 * follows slots that were asked for, not heard, is said once.
 */
export declare const settleProject: (project: Project, o: {
    footage: Readonly<Record<string, FootageInfo>>;
    said: SaidTable;
}) => Settled;
