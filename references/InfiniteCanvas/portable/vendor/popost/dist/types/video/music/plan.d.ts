import type { Runtime } from '../../runtime';
import { type MusicQuote } from '../hosted-api';
import { type ClipMusicBasis } from '../sound/modes';
import { type SoundFacts } from '../sound/reading';
import type { ClipMusicException, MusicPlan } from './provenance';
/** The exceptions by letter, as video-sound.md lists them: a to g. */
export declare const BASIS_LETTERS: Readonly<Record<string, ClipMusicBasis>>;
/** Exceptions that hold for the whole video, not one clip: one continuous clip (a), and music that changes by segment everywhere (b for "all"). */
export declare const WHOLE_VIDEO = "all";
/** A basis named by its letter (a..g) or its name; undefined for anything else. */
export declare const basisOf: (text: string) => ClipMusicBasis | undefined;
export declare const letterOf: (b: ClipMusicBasis) => string;
/** The recorded exception that lets this clip carry music: its own, else one for the whole video. */
export declare const exceptionFor: (list: readonly ClipMusicException[] | undefined, file: string) => ClipMusicException | undefined;
/** Whether the video has no bed at all because of an exception: one continuous clip, or music by segment over the whole video. */
export declare const noBedByException: (list: readonly ClipMusicException[] | undefined) => ClipMusicException | undefined;
/** Why an exception cannot be recorded as asked, or undefined. */
export declare const exceptionProblem: (basis: ClipMusicBasis, clip: string) => string | undefined;
/** The plan with one exception added (or replacing the one recorded for the same clip). A no-bed exception leaves the video without a bed. */
export declare const withException: (plan: MusicPlan, e: ClipMusicException) => MusicPlan;
export declare const withoutException: (plan: MusicPlan, clip: string) => MusicPlan;
/** One line per exception, for the user: the clip, the basis by letter and name, what it means, what it rests on. */
export declare const exceptionLines: (list: readonly ClipMusicException[] | undefined) => string[];
/**
 * The reading of the reference's sound: its facts and where they were read, or undefined when none is at hand. speech:
 * the confirmed kinds of its speech (describe's speech.json, or the template's), absent when they are not confirmed.
 */
export interface Reading {
    facts: SoundFacts;
    from: string;
    seconds?: number;
    speech?: readonly string[];
}
/** The spoken kinds the reference has (narration, on-camera); sung words and fragments are part of the music or noise. */
export declare const spokenKinds: (r: Reading | undefined) => string[];
/** Whether the reference's own music can be kept as the bed: a listener heard music, and nobody speaks over it. */
export declare const keepable: (r: Reading | undefined) => boolean;
/**
 * The reading for a project: the directory or file given (what describe wrote, a sound.json, or a template), else the
 * template the project was filled from (reference.facts.json names it).
 */
export declare const readingFor: (rt: Runtime, project: string, given?: string) => Promise<Reading | undefined>;
/** Generated music: its quote for a length, or why there is none now (no account; the generator is off or failed: HTTP 503). */
export type MusicOffer = {
    available: true;
    quote: MusicQuote;
} | {
    available: false;
    why: string;
};
export declare const UNAVAILABLE_NOW = "Generated music is not available on popost.ai right now (nothing was charged): the plan has no generated bed. The user's own music file still works (popost video music own).";
export declare const NO_ACCOUNT = "Generated music needs a connected popost.ai account (popost auth login): without one the plan has no generated bed. The user's own music file still works (popost video music own).";
/**
 * Whether an error of the music quote means the generator is off or out of reach. The quote never calls the generator,
 * so any UPSTREAM_ERROR on it (the platform answers 503 when music is switched off) says so, and so does a gateway's own
 * error page in front of the platform (a 502, 503 or 504 that is not the platform's envelope).
 */
export declare const musicUnavailable: (e: unknown) => boolean;
/** Asks once for the price of `seconds` of music; a 503 is an answer (unavailable), never retried. Other refusals are thrown. */
export declare const musicOffer: (rt: Runtime, seconds: number) => Promise<MusicOffer>;
/** What the reading proposes: a bed (the user's file, the reference's own music, or generated), none, or ask (it cannot tell). */
export type Proposal = {
    music: 'generated' | 'own' | 'reference' | 'none';
    style?: string;
    says: string;
} | {
    music: 'ask';
    says: string;
};
/** The lines for the user about keeping the reference's own music: what it is, that their own file goes first, and whose music it is. */
export declare const KEPT_SAYS = "Music: the reference's own music, kept as the one bed of the video (its soundtrack has no spoken words, so nothing of its old words comes along); every clip is asked for without music. Free. If the user gives a music file of their own, it goes first instead.";
export declare const RIGHTS_SAYS = "It is the original's music: post the video where that music may be used (the platforms' sound libraries often have it), or give a file of your own.";
/**
 * The default plan (R2, R5): the user's own file first; else the reference's own music when it can be kept (music, no
 * spoken words over it); else a generated bed when the reference has music and the generator answers; else none. A
 * reading that cannot tell (likely, unknown) proposes nothing until someone listens or the user says.
 */
export declare const proposal: (o: {
    reading?: Reading;
    ownFile: boolean;
    offer?: MusicOffer;
}) => Proposal;
/**
 * Why a chosen plan departs from the reading without the user's words (R5), or undefined. own is always allowed (the
 * user's file goes first).
 */
export declare const departure: (music: MusicPlan["music"], reading: Reading | undefined, asked: string | undefined) => string | undefined;
/** follow: the bed stops where the reference's music does (the default); none: it plays straight through. */
export type BreaksChoice = 'follow' | 'none';
/**
 * The plan with its music breaks: none without a bed; off when the choice (else the kept plan) says none; else the
 * reading's breaks, or the ones the kept plan recorded when no reading is at hand.
 */
export declare const withBreaks: (plan: MusicPlan, o: {
    reading?: Reading;
    choice?: BreaksChoice;
    kept?: MusicPlan;
}) => MusicPlan;
/**
 * The lines for the user about the breaks of a plan with a bed. dipsUnderSpeech: the dips the reading left out because
 * the reference has speech, said with them.
 */
export declare const breakLines: (plan: MusicPlan, dipsUnderSpeech?: number) => string[];
