import type { Phrase, Transcript } from '../speech/types';
export declare const SPEECH_FILE = "speech.json";
export declare const SPEECH_FORMAT = "popost-video-speech";
/** The sheets with one frame per phrase, at its middle: speech/phrases-01.jpg, -02 ... */
export declare const phraseSheetFile: (n: number) => string;
/** Phrases on one sheet. */
export declare const PHRASES_A_SHEET = 24;
/** The kinds a phrase can have; a whole reference can also have none or unknown. */
export declare const PHRASE_KINDS: readonly ["narration", "on-camera", "sung", "fragments"];
export type PhraseKind = (typeof PHRASE_KINDS)[number];
export type SpeechKind = PhraseKind | 'none' | 'unknown';
/** Why there is, or is not, a transcript: read, a video without sound, --no-speech, a transcription that failed, no transcriber. */
export type SpeechStatus = 'transcribed' | 'silent' | 'skipped' | 'failed' | 'no-tool';
/**
 * Fragments: speech that is no script. Words are heard for less than FRAGMENT_SHARE of the video's length and its
 * phrases have FRAGMENT_SYLLABLES syllables or fewer on average (a Chinese character or a Latin syllable each): a few
 * exclamations or single words in a video that is otherwise music or ambience. One sentence of narration is longer
 * than that, so it is not decided here but confirmed from the frames.
 */
export declare const FRAGMENT_SHARE = 0.15;
export declare const FRAGMENT_SYLLABLES = 4;
export interface SpeechPhrase {
    index: number;
    /** Source frames: said on start .. end-1. */
    start: number;
    end: number;
    text: string;
    /** Absent until confirmed (or decided by the program: fragments). */
    kind?: PhraseKind;
    /** The picture that shows the frame at the phrase's middle, and the time written under that frame. */
    picture?: {
        file: string;
        seconds: number;
    };
}
export interface SpeechFile {
    format: typeof SPEECH_FORMAT;
    version: 1;
    status: SpeechStatus;
    /** With skipped, failed and no-tool: the reason in a few words. */
    why?: string;
    fps: number;
    /** Seconds words are heard, and the video's length. */
    seconds: {
        spoken: number;
        video: number;
    };
    /** true: every phrase has its kind (or there is nothing to confirm). */
    confirmed: boolean;
    /**
     * 'sound-analysis': the kinds are a default the listener's reading gave (withHeardKinds), not a reader's look at the
     * frames; speech-kind confirm replaces them.
     */
    from?: 'sound-analysis';
    /** The kinds present, in the order of PHRASE_KINDS; ["none"] or ["unknown"] for a reference without phrases. */
    kinds: SpeechKind[];
    phrases: SpeechPhrase[];
}
/** Whether the phrases of a transcript are fragments (the constants above). */
export declare const isFragments: (phrases: readonly Phrase[], spokenSeconds: number, videoSeconds: number) => boolean;
/** The frame at the middle of a phrase. */
export declare const middleOf: (p: {
    start: number;
    end: number;
}) => number;
export interface SpeechInput {
    status: SpeechStatus;
    why?: string;
    transcript?: Transcript;
    /** The phrases of the transcript, cut at the shots (speech/index.ts, phrasesOf). */
    phrases?: readonly Phrase[];
    fps: number;
    /** The video's length in seconds. */
    duration: number;
}
/** The record of a reading: what the program can decide is decided, the rest waits for the frames. */
export declare const speechOf: (o: SpeechInput) => SpeechFile;
/**
 * Words inside the music: phrases this short and this sparse, in a sound whose music a listener heard vocals in, are
 * the song's words and not a script. General values, not calibrated on any set: a sung hook or a sampled shout is a
 * few words (syllablesOf counts at least one syllable a word and rounds up, so six short words come to about ten),
 * and a narrated video speaks for more than two fifths of its length.
 */
export declare const HEARD_SYLLABLES = 12;
export declare const HEARD_SHARE = 0.4;
/** What the listener said of the voices in the music (the hosted sound analysis; describe passes it on). */
export interface HeardVoices {
    music: boolean;
    vocals: 'none' | 'sung' | 'spoken-sample' | 'rap';
    speech?: string;
}
/**
 * A record whose open phrases get a default kind from what a listener heard: when the music has sung (or rapped)
 * vocals, or a spoken sample, and the phrases are short and sparse (HEARD_SYLLABLES, HEARD_SHARE), they are the
 * music's words: 'sung', or 'fragments' for a spoken sample. The record says where the kinds came from, and whoever
 * reads the frames can still confirm otherwise (speech-kind confirm). A record that is confirmed already, or has
 * nothing to confirm, is left as it is.
 */
export declare const withHeardKinds: (f: SpeechFile, heard: HeardVoices | undefined) => SpeechFile;
/** A record with the pictures of its phrases named: sheet k (from 1) shows phrases (k-1)*PHRASES_A_SHEET onward. */
export declare const withPictures: (f: SpeechFile) => SpeechFile;
/**
 * A new reading that found the same phrases as a confirmed record keeps that record's kinds: describing the same
 * video again does not ask the reader twice.
 */
export declare const keepConfirmed: (fresh: SpeechFile, old: SpeechFile | undefined) => SpeechFile;
/** Whether a value read from speech.json is a record. */
export declare const isSpeechFile: (v: unknown) => v is SpeechFile;
/** A voice-over belongs to the re-make only when the reference has narration. */
export declare const hasNarration: (f: Pick<SpeechFile, "kinds">) => boolean;
export interface KindProblem {
    at: string;
    message: string;
    fix: string;
}
/**
 * The record with the kinds a reader confirmed: per kind, ranges of phrase indexes ("0-3", "5"). A phrase named twice
 * with different kinds, a range outside the phrases and a phrase left without a kind are problems; the record is
 * returned only when there is none.
 */
export declare const confirmSpeech: (f: SpeechFile, given: Partial<Record<PhraseKind, readonly string[]>>) => {
    file?: SpeechFile;
    problems: KindProblem[];
};
/** Numbers as runs: 2-4, 7. */
export declare const runs: (xs: readonly number[]) => string;
/** What each kind means for the re-make, in a few words. */
export declare const KIND_MEANS: Readonly<Record<SpeechKind, string>>;
/** The line of REFERENCE.md about the kind of the speech. */
export declare const kindLine: (f: SpeechFile) => string;
/** A stretch of the reference with the kind of the speech in it, in source frames: what the beats are read with. */
export interface KindRange {
    start: number;
    end: number;
    kind: PhraseKind;
}
/** The confirmed phrases as ranges; undefined for a record that is not confirmed (the beats are then read without kinds). */
export declare const kindRanges: (f: SpeechFile | undefined) => KindRange[] | undefined;
/** What a template keeps of the record: why the speech is known or not, and the kinds. */
export interface SpeechFacts {
    status: SpeechStatus;
    kinds: SpeechKind[];
}
export declare const factsOfSpeech: (f: SpeechFile) => SpeechFacts;
