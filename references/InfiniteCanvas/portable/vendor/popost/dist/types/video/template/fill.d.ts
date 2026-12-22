import type { Runtime } from '../../runtime';
import { type RetargetPlan, type RetargetTiming } from '../retarget/index';
import { speakRetarget } from '../retarget/speak';
import type { Problem, Project } from '../types';
import { type Speaker } from '../voice/index';
import type { Wallet } from '../wallet';
import type { TemplatePackage } from './types';
/** The voice track of a spoken fill, relative to the project directory. */
export declare const VOICE_FILE = "assets/voice.m4a";
/** The template's structure on the fill's clock, under the name the preview and "compare" look for. */
export declare const STRUCTURE_FILE = "reference.measure.json";
/**
 * The steps of "retarget --speak" in one place: every caption line is spoken (with its "say" forms) into its own clip
 * under assets/voice/, time is re-flowed to the clips' lengths, and the clips are laid on one track (VOICE_FILE).
 * The plan's own "sound" (music) stays, under the voice (RetargetInput.music).
 */
export { speakRetarget };
export interface FillOptions {
    templateDir: string;
    fill: RetargetPlan;
    outDir: string;
    /** Speak the captions and re-flow the time to them (needs a speaker: o.speaker, or POPOST_TTS_CMD). */
    speak?: boolean;
    speaker?: Speaker;
    /** With speech: a beat keeps its reference length when its line is shorter, so the video is as long as the template unless a line runs over. */
    hold?: boolean;
    /** Preserve long silent reference holds when reflowing a narration take. */
    keepPauses?: boolean;
    /** With speech: a line that would run over its beat is sped up by at most this much (retarget/tempo.ts). */
    fitTempo?: number;
    /** Where the fill's files are (paths relative to it); they are copied into the project. Default: the project itself. */
    assetsDir?: string;
    /** What popost.ai speech and transcription may spend (wallet.ts); nothing without one. */
    wallet?: Wallet;
    /** The user's words that asked for a narration the reference does not have (speech-rules.ts): it then also reads on-camera lines no clip says. */
    voiceAsked?: string;
}
export interface FillResult {
    project?: Project;
    problems: Problem[];
    notes: string[];
    /** With speech: frames of each spoken line (0 for an empty one), and the re-flow. */
    spoken?: number[];
    timing?: RetargetTiming;
    /** Each segment's frames when some follow speech (video.json writes "follow" in place of them). */
    lengths?: number[];
}
/** Generated footage owns narration too. A reference's narration role is not permission to buy TTS. */
export declare const generatedNarrationProblems: (rt: Runtime, fill: RetargetPlan, dir: string, o: {
    speak?: boolean;
    voiceAsked?: string;
    nativeSkipped?: readonly number[];
}, pkg?: TemplatePackage) => Promise<Problem[]>;
/** fillTemplate on a template already loaded. */
export declare const fillPackage: (rt: Runtime, pkg: TemplatePackage, o: Omit<FillOptions, "templateDir">) => Promise<FillResult>;
export declare const fillTemplate: (rt: Runtime, o: FillOptions) => Promise<FillResult>;
