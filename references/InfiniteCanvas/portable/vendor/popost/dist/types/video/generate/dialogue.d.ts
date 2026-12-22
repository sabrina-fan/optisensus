import { type Pace } from '../retarget/pace';
import type { Problem } from '../types';
/** One line of a request: who says what, in which beat of the template (or, without beats, from when to when in the clip). */
export interface SpeechLine {
    speaker: string;
    text: string;
    beat?: number;
    at?: number;
    to?: number;
    offscreen?: boolean;
}
/** Native speech with timed lines: the model speaks them, lips and voice made together. */
export interface DialogueSpeech {
    mode: 'native';
    language: string;
    lines: SpeechLine[];
    shot?: number;
    /**
     * "line": the clip starts with its first line (a short lead before its beat), not with the shot that beat is in: a
     * take that begins in the middle of a shot, where a longer run of speech was cut for the model's longest clip.
     */
    start?: 'line';
    /** A delivery the user asked for (speech-budget.ts): "slow", or characters a second, with their words in paceAsked. */ pace?: 'slow' | number;
    paceAsked?: string;
}
/** A line with its slot in the clip, in seconds from the clip's first frame. */
export interface TimedLine {
    speaker: string;
    text: string;
    at: number;
    to: number;
    beat?: number;
    offscreen?: true;
}
export interface TimedDialogue {
    mode: 'native';
    language: string;
    lines: TimedLine[];
}
/** What the times are read from: the template's shots and beats on its clock, and how fast its speaker spoke. */
export interface BeatTimes {
    fps: number;
    /** The frame each shot starts at. */
    shots: readonly number[];
    beats: readonly {
        start: number;
        end: number;
        speech?: 'on-camera';
    }[];
    /** true: the template says which beats are said on camera (a template saved with the kinds of its speech). */
    kinds: boolean;
    pace?: Pace;
    /** The length of the template in frames (the end of its last shot); absent in times built before it was kept. */
    frames?: number;
}
export declare const isDialogue: (v: unknown) => v is DialogueSpeech;
/** A language tag in plain words ("en-US": "American English"); a tag the list does not know is said as it is. */
export declare const languageName: (tag: string) => string;
export declare const wideLanguage: (tag: string) => boolean;
/** Whether most of a line's characters are Han, kana or hangul. */
export declare const wideText: (text: string) => boolean;
/**
 * The fastest a line may have to be said: OVERRUN times the reference speaker's pace when it was measured in the
 * line's script, else OVERRUN times an ordinary pace (characters a second, counted as spokenChars counts them).
 */
export declare const ORDINARY_PACE: {
    readonly wide: 5;
    readonly latin: 15;
};
export declare const fastestPace: (text: string, pace?: Pace) => number;
/**
 * The shots of the template (from 1) a clip with timed lines plays over when it is placed as its lines ask: from its
 * first shot for as long as the clip lasts. Undefined when the lines name no shot or beat of a template.
 */
export declare const shotsPlayed: (s: DialogueSpeech, times: BeatTimes | undefined, seconds: number | undefined) => number[] | undefined;
/**
 * A free-form speaking clip (no template's beats, no seconds written): its lines get slots by an estimate of the
 * speaking rate, one after another: a third of a second before the first line and between lines, each line at an
 * ordinary pace (ORDINARY_PACE), never under 0.8 s. The clip is sized from them (estimatedSeconds); what the person
 * really says when is measured after the clip is made (sound/speech-check.ts), and the mix follows the measurement.
 */
export declare const ESTIMATE: {
    readonly lead: 0.3;
    readonly gap: 0.35;
    readonly least: 0.8;
    readonly tail: 0.5;
};
/** true: no line names a beat or seconds, and no template gives beats: the slots are estimated. */
export declare const isFreeForm: (s: DialogueSpeech, times: BeatTimes | undefined) => boolean;
export declare const estimatedLines: (s: DialogueSpeech) => TimedLine[];
/** The whole seconds a free-form clip needs for its lines: to the end of the last one and half a second more. */
export declare const estimatedSeconds: (s: DialogueSpeech) => number;
/**
 * The frame of the template a clip with beats starts at: where its first shot starts, or where its first line's beat
 * starts when that is a little earlier. A reference cuts in the middle of a sentence as often as between two, so a
 * beat can begin a few frames before the shot most of it is said in; the clip of that shot ("shot") may say it, and
 * then starts with it. "A little": less than half of the beat. Undefined without a template or a first shot.
 */
export declare const clipZero: (s: DialogueSpeech, times: BeatTimes | undefined) => number | undefined;
/** The lines with their slots in the clip; a line whose time cannot be told keeps none (the problems say why). */
export declare const timedLines: (s: DialogueSpeech, times: BeatTimes | undefined) => (TimedLine | undefined)[];
/** The dialogue of a request with every line timed, or undefined when a line has no time (dialogueProblems says which). */
export declare const timedDialogue: (s: DialogueSpeech, times: BeatTimes | undefined) => TimedDialogue | undefined;
/**
 * What is wrong with the dialogue of one request, each with its fix: the language, the lines' shape, who speaks, the
 * times (a beat of the template, never seconds by hand when the template has beats), that each line can be said in
 * its slot, and that the lines follow one another inside the clip.
 */
export declare const dialogueProblems: (s: DialogueSpeech, o: {
    at: string;
    cast: readonly string[];
    seconds?: number;
    times?: BeatTimes;
}) => Problem[];
/** The beats the lines of a list of requests name, each with the files that name it. */
export declare const beatsCovered: (requests: readonly {
    file?: string;
    speech?: unknown;
}[]) => Map<number, string[]>;
/**
 * Every beat the reference said on camera is said by exactly one clip: a beat two clips say, and a beat no clip of
 * the list (or of the project already: covered) says. A person who speaks on camera in the reference speaks on camera
 * in the re-make; leaving the line to a voice-over is not a way to make it.
 */
export declare const coverageProblems: (requests: readonly {
    file?: string;
    speech?: unknown;
}[], times: BeatTimes, covered?: ReadonlySet<number>) => Problem[];
/** The sentence that keeps music out of a clip of a video whose music is one separate track. */
export declare const NO_MUSIC = " No background music and no score in this clip: only the ambient sound of the scene, its sound effects and any dialogue. The music of the video is a separate track.";
/** The dialogue block of a prompt: the language in plain words, native lip-synced speech, each line with its time, and what must not be heard or seen. English whatever the lines' language; the lines are verbatim. */
/** NO_MUSIC in the language of the prompt. */
export declare const noMusic: () => string;
export declare const dialoguePrompt: (d: TimedDialogue) => string;
