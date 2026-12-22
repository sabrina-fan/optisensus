/**
 * Words on the timeline: the tokens of every audio track whose material names a words file, in project frames (the
 * conversion in the header of types.ts), and phrase spans placed on them. Pure and DOM-free: check and resolve share it.
 */
import type { Project, Span, WordToken, WordsFile, WordsInfo } from '../types';
import { type SpanFrames, type Timeline } from './spans';
/** What the build step read from each words file, by material id (compile/words.ts). A material not in it was not read. */
export type WordsTable = Readonly<Record<string, WordsInfo>>;
/** A token on the timeline, frames start .. end-1 of the project. key: its unit as phrases are matched (lower case). */
export interface PlacedToken {
    text: string;
    key: string;
    start: number;
    end: number;
    confidence: number;
}
/**
 * An audio track that plays a material with a words file. start / end: the track's frames (end only when "during"
 * ends it). tokens: absent when the file was not read or cannot be used (check reports it at the material).
 */
export interface TrackWords {
    track: string;
    material: string;
    start: number;
    end?: number;
    tokens?: PlacedToken[];
}
export declare const isWordsFile: (w: WordsInfo | undefined) => w is WordsFile;
/** Token frames at the file's rate as whole frames at the project's rate: rounded, in order, at least one frame each. */
export declare const toProjectFrames: (tokens: readonly WordToken[], fileFps: number, fps: number) => {
    start: number;
    end: number;
}[];
/** Every audio track whose material names a words file, in file order, with its words on the timeline. */
export declare const trackWords: (project: Project, tl: Timeline, table: WordsTable) => TrackWords[];
/** The track a span or a caption track names with "of" / "words", or the only one; undefined when that is not clear. */
export declare const pickWords: (words: readonly TrackWords[], of: string | boolean | undefined) => TrackWords | undefined;
/** Every token index at which the units start in this order. */
export declare const phraseIndexes: (tokens: readonly PlacedToken[], units: readonly string[]) => number[];
/** Where one occurrence of a phrase is spoken: its first and last token and their frames, and its lowest confidence. */
export interface PhrasePlace {
    first: number;
    last: number;
    start: number;
    end: number;
    confidence: number;
}
export declare const placeAt: (tokens: readonly PlacedToken[], first: number, count: number) => PhrasePlace;
/** Frames of a phrase span: from the first token's first frame - lead to its last token's last frame + hold. */
export declare const phraseFrames: (tl: Timeline, place: PhrasePlace, span: Span) => SpanFrames;
/** The place of a phrase span, when it is clear: one occurrence, or the one asked for. */
export declare const findPhrase: (tokens: readonly PlacedToken[], span: Span) => PhrasePlace | undefined;
/** Absolute frames of any span; undefined when it cannot be placed (check says why). */
export declare const placeSpan: (tl: Timeline, words: readonly TrackWords[], span: Span) => SpanFrames | undefined;
/** Units joined back into text: a space only between two Latin or digit units. */
export declare const joinUnits: (texts: readonly string[]) => string;
/**
 * The phrases of the words nearest to one that is not in them, by edit distance over windows of one unit fewer to
 * one unit more, nearest first, at most max, each once, with where it starts.
 */
export declare const nearestPhrases: (tokens: readonly PlacedToken[], phrase: string, max?: number) => {
    text: string;
    start: number;
}[];
