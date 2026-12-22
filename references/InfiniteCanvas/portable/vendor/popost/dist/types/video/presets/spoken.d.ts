/**
 * Captions that follow the words: the phase of a token at frame n, how it looks in that phase (style.spoken), and how
 * many characters a cue shows when its tokens appear as they are spoken. Pure functions of the frame, shared by the
 * page runtime and the tests (types.ts SpokenStyle, ResolvedWord).
 */
import type { ResolvedItem, ResolvedWord, SpokenStyle } from '../types';
import type { ElementState } from './motion';
export type TokenPhase = 'before' | 'spoken' | 'past';
/** Before its first frame, on its frames start .. end-1, or after them. */
export declare const tokenPhase: (w: ResolvedWord, n: number) => TokenPhase;
/** The box behind a spoken token when its background gives no padding or radius: fractions of the font size. */
export declare const SPOKEN_BACKGROUND: {
    readonly padding: 0.1;
    readonly radius: 0.2;
};
/** What a token looks like in one phase, on top of its base style. background: the spoken box is shown. */
export interface TokenLook {
    color?: string;
    weight?: number;
    opacity?: number;
    scale: number;
    background: boolean;
}
export declare const BASE_LOOK: TokenLook;
export declare const tokenLook: (s: SpokenStyle | undefined, phase: TokenPhase) => TokenLook;
/**
 * Characters shown at frame n when tokens appear as they are spoken: none before the first token starts, then every
 * character before the first token that has not started (so punctuation after a token shows with it).
 */
export declare const revealedChars: (words: readonly ResolvedWord[], length: number, n: number) => number;
/**
 * Characters of an item shown at frame n: as far as the typing of its entrance or exit has come, and for a cue whose
 * tokens appear as they are spoken (reveal), no further than the words have come.
 */
export declare const charsShown: (item: Pick<ResolvedItem, "words" | "reveal">, s: ElementState, length: number, n: number) => number;
