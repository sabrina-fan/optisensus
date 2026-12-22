/**
 * The trajectories of a measurement (measure/tracks.ts) in words, for the files a model reads: one line per path, with
 * the numbers a scene is set from (start and end, path angle, speed, size, duration, the shape of the edge). The samples
 * themselves are in tracks.json.
 */
import type { Measure, RevealEdge, Trajectory } from '../types';
import { ownEffect } from './known';
export { ownEffect };
export declare const TRACKS_FILE = "tracks.json";
export declare const ANGLES = "0 is to the right, 90 down, -90 up, 180 to the left";
/** The edge of the new picture, in a few words. */
export declare const edgeText: (e: RevealEdge) => string;
/** One trajectory as a line of a shot's file. */
export declare const trackText: (t: Trajectory, fps: number) => string;
/** A few words for the line of timeline.md. */
export declare const trackBrief: (t: Trajectory, fps: number) => string;
/** The trajectory of the change into shot n (from 1), and those of the shot's events. */
export declare const transitionTrack: (m: Measure, n: number) => Trajectory | undefined;
export declare const eventTracks: (m: Measure, n: number) => Trajectory[];
/** tracks.json: the trajectories with what their numbers mean. */
export declare const tracksFile: (m: Measure) => Record<string, unknown>;
