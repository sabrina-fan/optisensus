import type { Runtime } from '../../runtime';
import { type Transcriber } from '../speech/index';
import type { Problem } from '../types';
/**
 * The share of the script's words a clip must say, in order, to pass. A general value, not calibrated on any set:
 * a recogniser mishears a word in ten of clean speech now and then, and a clip that drops a clause loses more.
 */
export declare const MATCH_FLOOR = 0.8;
/** Words closer than this are one stretch of speech: a pause of a third of a second is inside a sentence. */
export declare const SPAN_GAP_SECONDS = 0.35;
/** The words of a text as they are compared: Latin words in lower case without punctuation, CJK one character each. */
export declare const comparedWords: (text: string) => string[];
export interface SpeechMatch {
    /** Words of the script, words heard, and how many of the script's were heard in order. */
    script: number;
    heard: number;
    matched: number;
    /** matched / script; 1 for an empty script. */
    share: number;
    /**
     * Words of the script not heard at all, and words heard that the script does not have, in order (the first 12 of
     * each); neither counts the words of a repetition or a substitution, which are listed apart (sound/speech-diff.ts).
     */
    missing: string[];
    extra: string[];
    /** Runs of words said twice where the script says them once, as heard ("音效"); absent when none. */
    repeated?: string[];
    /** Script words said as other words ({ script: "背景音", heard: "配" }); absent when none. */
    said?: {
        script: string;
        heard: string;
    }[];
}
/** The script's words against the heard words: how many were said in order, and what is missing or extra. */
export declare const matchSpeech: (script: string, heard: string) => SpeechMatch;
/**
 * When each line of the script was said, from the heard words matched to its words (seconds of the clip); null for a
 * line none of whose words was heard. The captions of a clip's lines follow these times (template fill).
 */
export declare const lineTimes: (lines: readonly string[], words: readonly {
    text: string;
    start: number;
    end: number;
}[]) => ({
    at: number;
    to: number;
} | null)[];
/** Words in seconds as stretches of speech: joined where they lie closer than SPAN_GAP_SECONDS. */
export declare const spokenSpans: (words: readonly {
    start: number;
    end: number;
}[], gap?: number) => [number, number][];
export interface MeasuredSpeech {
    /** The hash of the clip the words were heard in: a clip made again is measured again. */
    videoSha256: string;
    language: string;
    words: {
        text: string;
        start: number;
        end: number;
    }[];
    spans: [number, number][];
    match: SpeechMatch;
    /** When each line of the receipt was said (seconds of the clip), in the order of its lines; null for a line not heard. */
    lines?: ({
        at: number;
        to: number;
    } | null)[];
    /** The clip has no audio stream (it came back without sound): it says nothing, and nothing was transcribed. */
    silent?: true;
}
export declare const SPEECH_PROBLEM = "speech-not-as-written";
/** The problems of a measured clip: model omissions are warnings to disclose, not failed provider generations. */
export declare const speechMatchProblems: (file: string, m: SpeechMatch, key?: string) => Problem[];
/** The problem of a speaking clip that came back without an audio stream: none of its lines is heard. */
export declare const silentClipProblems: (file: string) => Problem[];
/** The measurement a receipt keeps for this very clip (its hash), or undefined when it was never measured or the clip changed. */
export declare const keptMeasurement: (rt: Runtime, dir: string, file: string) => Promise<MeasuredSpeech | undefined>;
/** The clips under assets/ of a project that were asked to say a script (a speech receipt with its text), as project paths. */
export declare const speakingClips: (rt: Runtime, dir: string, sub?: string, depth?: number) => Promise<string[]>;
/**
 * Transcribes a speaking clip of a project and writes what was measured into its receipt. Returns undefined for a
 * clip without a speech receipt (nobody was asked to speak in it), and the receipt's own measurement when the clip
 * was measured before (nothing is transcribed, or charged, twice). A clip that needs hearing and no transcriber throws.
 */
export declare const measureClipSpeech: (rt: Runtime, dir: string, file: string, transcriber?: Transcriber) => Promise<MeasuredSpeech | undefined>;
/**
 * Tries of one clip against a failure that passes by itself (speech/hosted.ts, passesBy: a dropped connection, a
 * timeout, a 5xx, a failed upload), and the pauses before the second and the third: an overloaded machine or network
 * mostly recovers within seconds, and a few tries keep a command from failing on one lost answer.
 */
export declare const CLIP_TRIES = 3;
export declare const CLIP_PAUSES_MS: readonly number[];
export interface PassingRetry {
    tries?: number;
    pausesMs?: readonly number[];
    /** A line for the user before each new try. */
    say?: (line: string) => void;
}
/**
 * attempt, tried again after a failure that passes by itself, with the pauses of CLIP_PAUSES_MS (rt.sleep in tests);
 * any other failure, and the last one, is thrown as it is. Safe for a paid transcription: the same sound finds its job
 * again, and nothing is charged twice for it.
 */
export declare const retryPassing: <T>(rt: Runtime, what: string, attempt: () => Promise<T>, o?: PassingRetry) => Promise<T>;
