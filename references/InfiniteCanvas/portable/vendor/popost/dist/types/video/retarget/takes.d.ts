import type { SpokenTime } from '../voice/index';
/** The most characters a take holds; a longer narration is spoken in several, cut between lines. */
export declare const TAKE_MAX = 1000;
/**
 * The most a narration in takes is sped up as a whole, by default, to keep the reference's length (pitch kept): the
 * way a narrator reads a little faster to fit the cut. --fit-tempo sets another cap (at most 1.5), also a lower one:
 * the reading is never sped up more than it allows; --fit-tempo 1: never.
 */
export declare const LENGTH_TEMPO = 1.25;
/** The cap of the length fit: --fit-tempo when given (1 forbids any change of tempo), else LENGTH_TEMPO. */
export declare const lengthCap: (fitTempo?: number) => number;
/**
 * The one tempo that brings the narrated video within `target` frames: 1 when it fits as spoken, the least that fits
 * up to `max`, else `max`. total(t): the video's frames with every take sped up t times (shorter as t grows).
 */
export declare const lengthTempo: (total: (t: number) => number, target: number, max: number) => number;
/** A pause of the reference between two lines longer than this (seconds) is kept: the take is cut there. */
export declare const HELD_GAP_SECONDS = 1;
export interface Take {
    lines: number[];
    text: string;
}
/** Where a line is spoken in its take: seconds from the take's first sound. */
export interface Span {
    start: number;
    end: number;
}
/** A line that ends a clause: it carries punctuation of its own at its end. */
export declare const endsClause: (line: string) => boolean;
/**
 * A narration punctuates its lines when at least half of the lines it says end with punctuation. A line without any
 * then runs on into the next ("打开一个" / "新对话。": one phrase drawn on two captions). In a narration written
 * without punctuation (bare caption lines) every line is a clause of its own.
 */
export declare const punctuates: (lines: readonly string[]) => boolean;
/**
 * The text of a take: its lines in order. A line without punctuation of its own at its end gets a light pause after
 * it, unless the narration punctuates its lines (runOn): the line then continues into the next without one.
 */
export declare const takeText: (lines: readonly string[], runOn?: boolean) => string;
/**
 * The narration as the voice reads it, apart from the captions that draw it ("narration" of a fill): whole sentences
 * with their own punctuation, the same words as the caption lines the voice says, in order. The captions then only
 * say where the picture breaks the text; the voice reads the sentences. first[i] / last[i]: the sentences the first
 * and the last word of line i lie in (-1: the voice does not say the line); ends[i]: line i ends with its sentence.
 */
export interface Sentences {
    texts: readonly string[];
    first: number[];
    last: number[];
    ends: boolean[];
}
/** The sentences of a narration laid over the lines the voice says, or what keeps them from fitting (problem). */
export declare const sentencesOf: (lines: readonly string[], narration: readonly string[]) => Sentences | {
    problem: string;
};
/**
 * The takes of the lines the voice says, by beat ('' : the voice says nothing there). With the narration's sentences
 * a take reads them as written and ends only where a sentence does.
 */
export declare const takesOf: (lines: readonly string[], sentences?: Sentences) => Take[];
/**
 * Where each line of a take is spoken in it, from the words the speaker timed (seconds from its first sound). The
 * lines' words are matched to what was said (align/index.ts); a word that was said otherwise takes the time of what
 * was said in its place, one nobody said shares the time around it. matched: the share of words said as written.
 */
export declare const lineSpans: (lines: readonly string[], words: readonly SpokenTime[]) => {
    spans: Span[];
    matched: number;
};
/** Words of the lines spread evenly over a take of `seconds`: when nothing timed or heard them. */
export declare const spreadWords: (lines: readonly string[], seconds: number) => SpokenTime[];
/** The reference's beats on the project's clock: where beat i starts and how long it is. */
export interface BeatClock {
    starts: readonly number[];
    slots: readonly number[];
}
/** A stretch of a take laid where its first line's beat begins: its lines, and the seconds of the take it holds. */
export interface TakePiece {
    lines: number[];
    from: number;
    to?: number;
    why?: string;
}
/** What the sound of a take says of its cuts: where the speaker paused (seconds), and the lines that run on into the next. */
export interface TakeSound {
    pauses?: readonly Span[];
    runsOn?: (line: number) => boolean;
}
/**
 * The middle of the pause the speaker left between two lines: the longest one around the place their word times give
 * (the pause after a clause is longer than a gap between two words), the nearest of two as long. undefined: none.
 */
export declare const pauseBetween: (pauses: readonly Span[], a: Span, b: Span) => number | undefined;
/**
 * A take stays whole unless keepPauses preserves a reference hold longer than HELD_GAP_SECONDS, or hold keeps a
 * beat longer than the voice needs. Then it is cut in the pause between the two lines: in the middle of the pause
 * heard there when the take's pauses are known (sound.pauses), else between the two lines' word times. A held beat
 * is not cut where its line runs on into the next (sound.runsOn). When the pauses are known, nothing is cut where the
 * speaker left none: a cut by word times alone falls inside a word, and a hold given up is the lesser fault.
 */
export declare const piecesOf: (take: Take, spans: readonly Span[], ref: BeatClock, fps: number, hold: boolean, keepPauses?: boolean, sound?: TakeSound) => TakePiece[];
/**
 * What the re-flow needs from the pieces: frames[i], how long line i is spoken; next[i], how many frames after line
 * i starts the next line of its piece starts (from the piece's first line, so that rounding does not add up).
 */
export declare const flowOf: (pieces: readonly TakePiece[], spanOf: (i: number) => Span, fps: number, count: number) => {
    frames: number[];
    next: (number | undefined)[];
};
