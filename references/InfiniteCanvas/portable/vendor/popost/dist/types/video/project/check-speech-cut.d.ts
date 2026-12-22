/**
 * What the check of a speaking clip's cuts (check-sound.ts, nativeSpeechSplices) says beyond where a cut lies. A play
 * that ends inside a line the clip was heard saying gets the length its segment (or window) must have to hold the
 * words, and the way to let that length follow the clip ("follow", timeline/follow.ts). Clips whose speech times are not
 * known count as speech from their first frame to their last, so every cut of them would be one: instead of a warning on
 * each, one warning names them and says what to run.
 */
import type { Problem, Project, Resolved } from '../types';
/** How much longer a play must last: to finish the words it cuts, and to hold all the clip says after them (frames). */
export interface Holding {
    more: number;
    all?: {
        more: number;
        until: number;
    };
}
/**
 * The sentence for a play ("<id>.audio") that must last longer to hold its words: its segment's length and how to let
 * it follow, or its window's. '' when the play is not a segment's footage or a window.
 */
export declare const holdingLength: (r: Resolved, project: Project, id: string, h: Holding) => string;
/** One warning for the plays of clips whose speech times are not known, in place of a warning at each. */
export declare const unknownSpeechOnce: (problems: readonly Problem[], files: readonly string[]) => Problem[];
