/**
 * What the speaking clips of a project say, for the lengths and the spans that follow speech (timeline/follow.ts): the
 * lines of each clip's speech receipt (<clip>.speech.json) with their times in seconds of the clip. The times are those
 * heard in this very clip, from popost video speech-check's measurement (its hash is the clip's) or from the clip's
 * speech observation, each line placed on the words sorted to it (placeWords); a line none of whose words was heard is
 * null, and words that belong to no line are kept apart ("besides"), so that no length follows into them.
 * Without either, the slots the lines were asked for. A video material without a receipt with lines is left out.
 */
import type { Runtime } from '../../runtime';
import type { Project } from '../types';
import type { SaidClip, SaidTable } from '../timeline/follow';
type Word = {
    text: string;
    start: number;
    end: number;
};
/**
 * The heard words sorted to the lines: a word said as written belongs to its line; a word heard in place of a script
 * word (a homophone, a misheard name) belongs to that word's line, so a line whose last word was misheard still ends
 * after it; between two lines, such words go to the earlier line from the front and to the later one from the back.
 * A line none of whose words was heard as written is null. besides: runs of words that belong to no line (at least
 * MIN_RUN_UNITS: the first words of another take's line left in by a cut, something the speaker added).
 */
export declare const placeWords: (texts: readonly string[], words: readonly Word[]) => {
    times: ({
        at: number;
        to: number;
    } | null)[];
    besides: [number, number][];
};
/** What one clip says, or undefined when its receipt has no lines. root: the project directory; file: as video.json names it. */
export declare const saidByClip: (rt: Runtime, root: string, file: string) => Promise<SaidClip | undefined>;
/** What every video material of the project with a speech receipt says, by material id. root: the project directory. */
export declare const readSaid: (rt: Runtime, root: string, project: Project) => Promise<SaidTable>;
export {};
