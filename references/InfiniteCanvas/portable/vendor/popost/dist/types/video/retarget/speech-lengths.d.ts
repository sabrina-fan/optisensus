/**
 * Which shots of a fill take their length from the speech of their clip ("follow", types.ts Follow), and the lengths
 * that gives them now. The reference's shot lengths are what the clips were asked for; once a clip is made, a shot that
 * sounds it lasts as long as it speaks. A run of footage shots over one clip (runs.ts) ends each of its segments at the
 * end of the last line the reference says in it (the receipt numbers the lines by their beats), and the last one at
 * the end of what the clip says; a segment no line ends in keeps the reference's length and the clip plays on through
 * it ("in": "continue"). A shot whose whole length a speaking window fills (an item that plays the shot through) lasts
 * as long as the window speaks. One take may be played by several of these (a full-frame shot for one line, a window
 * for the next): each then plays the lines the reference says in its shots and no more ("from", "until"), so that no
 * word is heard twice and nobody cuts the take into files. Windows of one take in shots in a row play it on: each after
 * the first starts where the shot before stopped it ("continues" on its track), ends after its own lines, and a shot no
 * line ends in keeps the reference's length while the take runs through it, so the mouth and the words are continuous
 * across the cuts. After a break (a shot that does not play the take) a use starts at its line. Shots without speech
 * keep the reference's rhythm.
 *
 * The lengths are worked out by the same settling the build does (timeline/follow.ts) on what the clips say
 * (project/said.ts), so the project as filled and as built agree frame for frame; when a clip is measured again or
 * made anew, the build follows it and the fill need not run again. Not with a voice-over: its lines are laid on frames
 * of the whole video, and a length that moves would move them out of place. Pure: retarget/clips.ts reads the files.
 */
import type { Follow, Problem, Project } from '../types';
import { type SaidClip } from '../timeline/follow';
import { type FootageClock } from './runs';
export interface SpeechLengthInput {
    shots: readonly unknown[];
    /** For each shot (from 0), the shot its segment starts with (blocks.ts). */
    blockOf: readonly number[];
    /** Each shot's length and first source frame as the fill has them before (project frames; frames of the clip). */
    lengths: readonly number[];
    ins: readonly (number | undefined)[];
    fps: number;
    /** The reference's caption beats and shot starts, in project frames on the reference's clock. */
    beats: readonly {
        start: number;
        end: number;
    }[];
    refStarts: readonly number[];
    refTotal: number;
    footage?: Readonly<Record<string, FootageClock>>;
    /** What each clip with a speech receipt says, by its path in the plan (project/said.ts). */
    said?: Readonly<Record<string, SaidClip>>;
    beds?: readonly {
        shots: readonly [number, number];
    }[];
}
export interface SpeechLengths {
    /** By the first shot of a segment: how its length follows speech. */
    follow: ReadonlyMap<number, Follow>;
    /** First shots of segments that play the clip of the segment before on, written "in": "continue". */
    continues: ReadonlySet<number>;
    /** Files whose lines the following segments play (their captions are placed by the line). */
    files: ReadonlySet<string>;
    /** Each shot's length now. */
    lengths: number[];
    /** By shot: the items (by index) whose window plays its take on from the shot before ("continues" on the track). */
    playsOn: ReadonlyMap<number, ReadonlySet<number>>;
}
/**
 * The segments of a fill that follow speech and the lengths they have now; none when no shot sounds a clip whose lines
 * are known, or when settling refuses (the problems say why, as warnings: the fill keeps the reference's lengths).
 */
export declare const speechLengths: (o: SpeechLengthInput) => SpeechLengths & {
    problems: Problem[];
};
/** "in": "continue" as video.json has it, in place of the flag the build reads (Base.continues). */
export declare const writtenProject: (project: Project) => unknown;
/** A footage base that plays the clip of the segment before on ("in": "continue"), in place of a frame of its own. */
export declare const continuing: <B extends object>(base: B, yes: boolean) => B;
/** The piecewise linear map from frames on one set of knots (shot starts and the end) to another. */
export declare const knotMap: (xs: readonly number[], ys: readonly number[]) => ((frame: number) => number);
/** The fill's note on the lengths that follow speech: each such segment's length in the reference and now. */
export declare const followNote: (sl: SpeechLengths, blockOf: readonly number[], before: readonly number[], now: readonly number[], fps: number) => string;
