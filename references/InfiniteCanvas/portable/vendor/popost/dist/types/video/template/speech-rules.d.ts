import type { Runtime } from '../../runtime';
import { type SpeechFacts } from '../describe/speech-kind';
import type { BeatTimes } from '../generate/dialogue';
import type { RetargetPlan } from '../retarget/index';
import type { Problem } from '../types';
import type { TemplatePackage } from './types';
export declare const VOICE_ASKED_FILE = "voice-asked.json";
/** The user's words that asked for a narration, as the project keeps them; undefined when it keeps none. */
export declare const readVoiceAsked: (rt: Runtime, project: string) => Promise<string | undefined>;
export declare const recordVoiceAsked: (rt: Runtime, project: string, asked: string) => Promise<void>;
/** The words given with --voice-asked, else the project's record. An empty quote is no quote. */
export declare const voiceAskedOf: (rt: Runtime, given: string | undefined, project: string | undefined) => Promise<string | undefined>;
export declare const VOICE_FIX: string;
/**
 * A voice the reference gives no reason for. speech: the kinds the template (or the described reference) keeps;
 * absent (saved before the kinds existed): nothing is held. wants: where a voice enters, in the caller's words.
 */
export declare const voiceProblems: (speech: SpeechFacts | undefined, wants: readonly string[], asked: string | undefined) => Problem[];
/** Where a fill and a command's options ask for a voice. */
export declare const voiceWanted: (fill: Pick<RetargetPlan, "voice" | "say" | "narration">, o?: {
    speak?: boolean;
    voice?: boolean;
}) => string[];
/** The times a clip's lines are read from (generate/dialogue.ts): the template's shots as a fill cuts them, and its beats. */
export declare const beatTimesOf: (pkg: TemplatePackage) => BeatTimes;
/** The clips a fill shows or sounds: the footage of its shots, their clip items, its beds. */
export declare const clipsOf: (fill: RetargetPlan) => string[];
/**
 * The beats of the fill that a clip of it says, among the template's on-camera beats: those its speech receipt names,
 * and for a clip made with the first form of speech (one speaker's words over the whole clip, no beat named) the
 * on-camera beats that begin in a shot the clip fills.
 */
export declare const saidByClips: (rt: Runtime, pkg: TemplatePackage, fill: RetargetPlan, dir: string) => Promise<Map<number, string[]>>;
/**
 * The beats the voice-over leaves alone: every on-camera beat, unless the user asked for a narration, which then also
 * reads the on-camera lines no clip says.
 */
export declare const beatsNotSpoken: (pkg: TemplatePackage, said: ReadonlyMap<number, string[]>, asked: string | undefined) => number[];
/** beatsNotSpoken of a fill whose files are in dir. */
export declare const dialogueOf: (rt: Runtime, pkg: TemplatePackage, fill: RetargetPlan, dir: string, asked: string | undefined) => Promise<number[]>;
/**
 * The fill against the on-camera beats, with its files at hand: each such line is said by exactly one clip of the
 * fill. Without a narration the user asked for, a line no clip says is refused: a person who speaks on camera in the
 * reference is never re-made as silent footage with a voice over it.
 */
export declare const dialogueFillProblems: (rt: Runtime, pkg: TemplatePackage, fill: RetargetPlan, dir: string, asked: string | undefined) => Promise<Problem[]>;
/**
 * How far each beat a clip of the fill says was really said from the slot its line was asked for, in seconds (start and
 * end): from the clips' measured speech (popost video speech-check wrote it into their receipts, for the clip as it is
 * now). The captions of those beats follow what was said (retarget). A beat without a measurement is not in the map.
 */
export declare const heardShifts: (rt: Runtime, fill: RetargetPlan, dir: string) => Promise<Record<number, {
    start: number;
    end: number;
}>>;
