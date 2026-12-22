/**
 * The rounds of a review (references/video-step-7-deliver.md), counted from the compares of the record of renders and
 * reviews (render/record.ts): a round is one state of the project's picture that was compared, and a shot that stays
 * among the worst with a similar score from round to round is named, so that it is fixed or written down with a reason
 * that holds. What compare's next says of the round comes from here.
 */
import type { CompareEntry } from './record';
/** Shot scores (0..1) this close in two rounds are the same: fixing what made a shot worst moves its score further. */
export declare const SIMILAR = 0.05;
/**
 * Rounds the review asks for at least, and at most (references/video-step-7-deliver.md). One round is enough when it
 * finds nothing to fix; a fix is always rendered and compared again, so every change is checked, and three rounds are
 * the most: a second round forced on a render that needed nothing, and a fourth, cost a render each without changing
 * what the viewer sees.
 */
export declare const ROUNDS: {
    readonly least: 1;
    readonly most: 3;
};
export interface StillWorst {
    shot: number;
    /** The first round of the run of rounds in which the shot was among the worst with a similar score, and that score. */
    since: number;
    then: number;
    now: number;
    by: string;
}
export interface RoundReview {
    round: number;
    /** This state of the project was compared before, by another render of it: the round does not advance. */
    again: boolean;
    stillWorst: StillWorst[];
}
/** The round of the last compare, and the shots that stayed worst with a similar score since an earlier round. */
export declare const roundsOf: (compares: readonly CompareEntry[]) => RoundReview;
/** What the round asks, for compare's next. */
export declare const roundNext: (r: RoundReview | undefined) => string;
