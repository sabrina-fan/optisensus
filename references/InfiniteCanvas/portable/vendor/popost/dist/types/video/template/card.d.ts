import type { TextTrack } from '../text/types';
import type { Slots, Template } from './types';
export declare const MAX_TOKENS = 600;
/** What a shot's reading adds to the budget: what each shot holds is what a fill needs most after its lines. */
export declare const READ_TOKENS = 40;
/** The card's budget: MAX_TOKENS, and READ_TOKENS for each shot the reading of the frames describes. */
export declare const cardBudget: (tpl: Template) => number;
export interface CardSource {
    /** The source's text, with the roles the speech gave it: titles and labels are named in the shots. */
    text?: TextTrack;
    /** Frame rate of the source the text was read from. */
    sourceFps?: number;
    /** How the path of a picture the template keeps (relative to the template directory) is shown. Default: as kept. */
    picture?: (p: string) => string;
}
/** Indexes as runs: 0, 2-4, 9. */
export declare const runsText: (xs: number[]) => string;
/** TEMPLATE.md, and its size in rough tokens. */
export declare const templateCard: (tpl: Template, slots: Slots, src?: CardSource) => {
    text: string;
    tokens: number;
};
