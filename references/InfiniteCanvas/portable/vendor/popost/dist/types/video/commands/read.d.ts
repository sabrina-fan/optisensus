import { type MotionComparison, type ShotDifference } from '../score/shots';
import { type TrackDifference } from '../score/tracks';
import type { Measure } from '../types';
import { type Commands } from './shared';
/** The command that shows a shot of worst, the other video's frame (A) beside the reference's (B), at full width up to 1280. */
export declare const lookCommand: (typed: {
    reference: string;
    other: string;
}, m: Measure, d: ShotDifference) => string | undefined;
/** What the motion amounts say, and what to do about a shot that moves much less or much more than its reference shot. */
export declare const motionNote: (m: MotionComparison) => string;
/** What the paths say: how many of the reference's differ, and where the numbers to set a scene from are. */
export declare const pathsNote: (paths: readonly TrackDifference[]) => string;
/** The shots of a measurement that repeat frames at a steady interval often enough to stutter (ShotMeasure.repeats). */
export declare const repeatedShots: (m: Measure) => {
    seconds: [number, number];
    every: number;
    perSecond: number;
    frames: number;
}[];
export declare const REPEATS_NOTE = "Shots of the other video that move and show the same picture twice at a steady interval (every: one frame in that many; perSecond: how often): footage of a lower frame rate than the video's shown frame by frame, which stutters on steady motion. Where the shot's motion is steady (an object moving, a camera move), add \"resample\": \"interpolate\" to that footage's use in video.json (popost video check names the uses), and show a clip as footage (a base or a video item), never as frames drawn by a scene. A clip in which a person talks stays as it is. reference: the reference's own shots that do the same, when it has any.";
export declare const NOT_RECOVERED_NOTE = "What the reading of the reference did not recover, and what its reader added. The delivery notes list every entry: what was not recovered, and what the re-make does instead (\"assumed\", or what you drew there). An entry you settled since says so.";
export declare const readCommands: Commands;
/** Command groups with commands of their own, e.g. `popost video scene check`. */
export declare const readGroups: Readonly<Record<string, Commands>>;
/** `popost video measure curve ...`: commands under the name of the `measure` command, told from it by their first word. */
export declare const measureGroup: Commands;
