/**
 * The reading of a reference's sound, as describe writes it (sound.json) and as the card, the template and the plan
 * say it: what a program measured (sound/measure.ts), what a listener said (the hosted sound analysis, when it ran),
 * and what follows for the re-make. Whether the re-make has music, ambience and effects follows this reading, not
 * taste (video-sound.md, rules R2 and R5): music in the reference means one music bed for the whole video; no music
 * means none; a reading that could not tell says so and plans none until someone listens. Pure.
 */
import type { SoundAnalysisResult } from '../hosted-api';
import { type MusicBreak } from './breaks';
import type { SoundMeasure } from './measure';
export declare const SOUND_FILE = "sound.json";
export declare const SOUND_FORMAT = "popost-video-sound";
/**
 * Why there is, or is not, a listener's reading: done; the video has no sound; --no-sound-analysis; no account is
 * connected; the platform does not offer it (an older server); the sound is longer than it takes; it failed.
 */
export type AnalysisStatus = 'done' | 'silent' | 'skipped' | 'no-account' | 'unavailable' | 'too-long' | 'failed';
export interface SoundAnalysisRecord {
    status: AnalysisStatus;
    why?: string;
    id?: string;
    chargedCredits?: number;
    result?: SoundAnalysisResult;
}
export type Known = 'yes' | 'no' | 'unknown';
/** What the re-make is held to: the facts of the reference's sound in a few fields, each with how it is known. */
export interface SoundFacts {
    /** yes and no: a listener said so (or the video is silent). likely: only measured (a steady pulse through the sound). unknown: nobody listened. */
    music: Known | 'likely';
    /** One line of style when a listener gave one: genre, mood, instruments. */
    style?: string;
    tempo?: 'slow' | 'medium' | 'fast';
    /** Beats a minute: the listener's when given, else the measured grid's when its confidence is at least TEMPO_SURE. */
    bpm?: number;
    vocals?: 'none' | 'sung' | 'spoken-sample' | 'rap';
    sections?: {
        from: number;
        to: number;
        what: string;
    }[];
    /** Where the music stops on purpose for a moment (sound/breaks.ts), in seconds; absent when it never does or nobody heard music. */
    musicBreaks?: MusicBreak[];
    /** Dips of the level not taken for music breaks because the reference has speech (sound/breaks.ts); absent when none. */
    dipsUnderSpeech?: number;
    ambience: Known;
    ambienceWhat?: string;
    /** One-shot effects a listener named, with their times in seconds. */
    effects: {
        at: number;
        what: string;
        kind: string;
    }[];
    /** Whether the effects are known: yes with some, no when a listener heard none, unknown when nobody listened. */
    sfx: Known;
    /** The share of the picture's cuts that lie on a beat, with what cuts placed without regard to the beat would give. */
    cutsOnBeat?: {
        share: number;
        byChance: number;
        bpm: number;
    };
    /** The default sound plan of the re-make (R2, R5). */
    plan: SoundPlanDefault;
}
/** bed: one music track under the whole video. none: no music. ask: the reading cannot tell; nothing is planned until someone listens or the user says. */
export interface SoundPlanDefault {
    music: 'bed' | 'none' | 'ask';
    sfx: Known;
    ambience: Known;
    says: string[];
}
export interface SoundFile {
    format: typeof SOUND_FORMAT;
    version: 1;
    /** The hash of the sound as it was read (16 kHz, one channel), so that the same sound is not analysed, or paid for, twice. */
    audioSha256?: string;
    measured?: SoundMeasure;
    analysis: SoundAnalysisRecord;
    facts: SoundFacts;
}
/** A measured tempo counts as the sound's from this confidence on; below it the grid is a guess and is called one. */
export declare const TEMPO_SURE = 0.3;
/** Music is "likely" from a measurement alone with a sure tempo and at least this many onsets a second. */
export declare const LIKELY_MUSIC_ONSETS = 1;
/** Cuts follow the beat when their share on it is at least twice what chance gives, and at least a half. */
export declare const CUTS_FOLLOW: {
    readonly timesChance: 2;
    readonly share: 0.5;
};
export declare const planOf: (f: Omit<SoundFacts, "plan">, status: AnalysisStatus) => SoundPlanDefault;
/**
 * The facts of a reading. hasAudio false: a silent video, where everything is a plain no. Speech the listener heard
 * leaves the dips out of the music breaks; confirmed speech kinds do the same later (factsUnderSpeech).
 */
export declare const factsOf: (o: {
    hasAudio: boolean;
    measured?: SoundMeasure;
    analysis: SoundAnalysisRecord;
}) => SoundFacts;
export declare const soundFileOf: (o: {
    hasAudio: boolean;
    audioSha256?: string;
    measured?: SoundMeasure;
    analysis: SoundAnalysisRecord;
}) => SoundFile;
/**
 * The facts of a sound.json; one written before music breaks were read gets them from what it measured (the same rule,
 * so the same reading gives the same breaks).
 */
export declare const factsWithBreaks: (file: SoundFile) => SoundFacts;
/**
 * The facts once the kinds of the reference's speech are confirmed (describe, template save, the music plan, a fill):
 * with speech, the dips are taken out of the music breaks and counted, the silences stay, and the plan says so. Facts
 * without dips are returned as they are.
 */
export declare const factsUnderSpeech: (f: SoundFacts, kinds: readonly string[] | undefined) => SoundFacts;
export declare const isSoundFile: (v: unknown) => v is SoundFile;
/** Whether the picture's cuts follow the beat (CUTS_FOLLOW). */
export declare const cutsFollowBeat: (c: SoundFacts["cutsOnBeat"]) => boolean;
/** The music in one line: present or not, how it is known, its style and tempo. */
export declare const musicLine: (f: SoundFacts, status: AnalysisStatus) => string;
/** The lines of REFERENCE.md about the sound (without a leading "- "): music, ambience, effects, the beat and the cuts, the default plan. */
export declare const soundLines: (file: SoundFile) => string[];
/** The section of timeline.md: effects and sections with their times, the onsets the strongest first, the beats. */
export declare const soundSection: (file: SoundFile) => string[];
