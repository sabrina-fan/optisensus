/**
 * Speech of one clip that the video plays twice. A take that says several lines is used more than once (a full-frame
 * shot for one line, a window for the next), and each use must play its own lines: when two uses that sound the clip
 * cover the same stretch of its speech, those words are heard twice in the video, wherever on the timeline the two
 * uses lie. The cut checks (check-sound.ts, nativeSpeechSplices) see each use by itself and two uses back to back; this
 * one compares every pair. Pure: reads the resolved audio, like them.
 */
import type { Problem, Project, Resolved } from '../types';
import type { FootageTable } from '../timeline/resolve';
/**
 * Speech both uses play, under which nothing is reported (seconds of the clip): a use that starts at a line keeps a
 * short lead of air before it, and the one before keeps a tail after its last word; where two lines are said almost
 * without a pause those overlap by less than this.
 */
export declare const SAME_SPEECH_SECONDS = 0.15;
/** Two uses of a speaking clip whose source ranges overlap in its speech: an error that names both. */
export declare const speechPlayedTwice: (r: Resolved, project: Project, footage: FootageTable) => Problem[];
