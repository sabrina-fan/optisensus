/**
 * Speech of a video: extract the sound, have a transcriber recognise it, keep the words in source frames.
 * With a connected popost.ai account the transcriber is popost.ai's (hosted.ts), paid in credits that the command
 * prices first and spends only with --confirm --max-credits N. A transcriber of the user's own goes first when it is
 * set: a command named by POPOST_ASR_CMD, called as: <command> <audio.wav> <out.json> [language]
 *   out.json  { "language": "zh", "words": [{ "text": "...", "start": 1.02, "end": 1.16, "confidence": 0.99 }] }
 * with times in seconds. skills/popost/tools/video/asr-faster-whisper is one such command for the development loop.
 */
import type { Runtime } from '../../runtime';
import type { OnStage } from '../progress';
import type { Wallet } from '../wallet';
import type { Phrase, RawTranscript, SpokenWord, Transcriber, Transcript } from './types';
export type { Phrase, RawTranscript, SpokenWord, Transcriber, Transcript } from './types';
/** Which transcriber a command gets: the user's own (POPOST_ASR_CMD), else popost.ai's with an account, else none. */
export declare const transcriberKind: (rt: Runtime) => "own" | "hosted" | undefined;
/**
 * The transcriber behind POPOST_ASR_CMD when the user set it; else popost.ai's for a connected account, paying within
 * `wallet` (nothing without one); else undefined (speech is then simply not read). The transcriber runs its command
 * through `rt`, the runtime of the command that asked for it.
 */
export declare const commandTranscriber: (rt: Runtime, wallet?: Wallet) => Transcriber | undefined;
/** Why there is no transcriber, for "leftOut" and errors. */
export declare const NO_TRANSCRIBER: string;
/** How to get one: the hosted route first. */
export declare const TRANSCRIBER_HINT: string;
/**
 * Seconds to source frames. A word always lasts at least one frame and never starts before the word before it ends.
 * Recognisers split an unfamiliar Latin word into pieces ("An", "ime") and mark a new word with a leading space:
 * a Latin piece without that space is joined to the Latin word before it.
 */
export declare const toFrames: (raw: RawTranscript, fps: number) => Transcript;
/** Reads the speech of a video. Returns undefined when the video has no sound. onStage: for a progress line. */
export declare const transcribe: (rt: Runtime, video: string, transcriber: Transcriber, language?: string, onStage?: OnStage) => Promise<Transcript | undefined>;
/** Joins words the way their script is written: no space between CJK characters, a space between other words. */
export declare const joinWords: (words: {
    text: string;
}[]) => string;
/**
 * About how many syllables a word is spoken in: one per CJK character; one per character of a short run of capitals
 * or digits (spelled out: "AI", "MP4"); one per 2.5 letters of any other Latin word. At least one.
 */
export declare const syllablesOf: (text: string) => number;
/** Frames a syllable takes at the speaker's usual pace: the median over the words, at least 1. */
export declare const paceFramesOf: (words: SpokenWord[]) => number;
/**
 * The pause before each word, in frames (Infinity before the first). It is the silence between the two words plus the
 * time the word lasts beyond its syllables at the speaker's usual pace (paceFramesOf): recognisers that
 * give contiguous word times hide a pause inside the word after it. Measured on the development set, where one
 * recogniser gave no gap at all in 222 of 223 word joins: the extra time sits at sentence starts (12 to 14 frames for a
 * one-syllable word spoken in 4).
 */
export declare const pausesOf: (words: SpokenWord[], pace?: number) => number[];
/** A phrase is at most this long unless the caller says otherwise: about one caption line of a short video, spoken. */
export declare const MAX_PHRASE_SECONDS = 3.5;
export interface PhraseOptions {
    /** A pause of at least this many frames ends a phrase. Default: a quarter of a second. */
    pauseFrames?: number;
    /** No phrase is longer than this (unless it is one word): a longer one is cut at its largest pause. Default: MAX_PHRASE_SECONDS. */
    maxFrames?: number;
    /** Frames at which a shot begins: a phrase is cut there, between the two words around it, when both parts last at least half a second. */
    boundaries?: number[];
    /** Frames a syllable takes at the speaker's usual pace, when the words are a part of a longer speech (paceFramesOf of the whole). */
    pace?: number;
    /**
     * A phrase shorter than this joins the phrase before or after it when no pause lies between them (inside one shot,
     * and within maxFrames): "Sí," is not a line of its own. Default 0: every phrase is kept. The beats of a reference
     * use MIN_PHRASE_SECONDS.
     */
    minFrames?: number;
}
/** A line a voice can say on its own lasts about this long. Shorter phrases were 20 of 28 beats in a fast dialogue, and speaking each alone made the video 76% longer. */
export declare const MIN_PHRASE_SECONDS = 1;
/**
 * Splits the words into phrases a person would call lines: at pauses of at least pauseFrames (pausesOf, so a pause a
 * recogniser hid inside a word counts), after a word that ends a clause (the recogniser's own punctuation), at shot
 * boundaries when they are given, and never longer than maxFrames: a longer stretch is cut at its largest pause.
 */
export declare const phrasesOf: (t: Transcript, o?: PhraseOptions) => Phrase[];
/** Characters a second of the speech, over the time words are being said (pauses and punctuation left out). */
export declare const paceOf: (t: Transcript | undefined) => {
    charactersPerSecond: number;
    language: string;
} | undefined;
