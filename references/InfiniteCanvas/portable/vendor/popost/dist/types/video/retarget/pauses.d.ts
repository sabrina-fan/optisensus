/**
 * Where a speaker really paused in a take: the quiet stretches of its sound. A take is cut by these and not by the
 * speaker's word times alone: word times say where a line begins to within a tenth of a second, and a cut that far
 * off lands inside the next word (its first sound heard, a gap, then the word again: a stutter).
 */
import type { Runtime } from '../../runtime';
import type { Span } from './takes';
/** The shortest quiet stretch that counts as a pause (seconds). */
export declare const MIN_PAUSE_SECONDS = 0.05;
/** The quiet stretches of samples (-1..1) at `rate`, in seconds; the speech level is the 95th percentile of its frames. */
export declare const quietRuns: (pcm: Float32Array, rate: number) => Span[];
/** The pauses of a clip's sound, in seconds from its start. */
export declare const pausesOf: (rt: Runtime, file: string) => Promise<Span[]>;
