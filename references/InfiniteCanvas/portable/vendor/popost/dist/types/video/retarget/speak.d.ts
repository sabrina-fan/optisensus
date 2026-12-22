/**
 * A plan with a voice: the lines of every beat are spoken (a beat the reference only said is spoken and not drawn),
 * time is re-flowed to the spoken lines, the clips are laid on one track, and the words of that track are written token
 * by token: from the speaker's own word times when it gives them, else from a transcript of the mixed voice when a
 * transcriber is available, else spread evenly over each line. With fitTempo, a line that would run over its beat is
 * first sped up a little (tempo.ts). Notes say which lines ran long and what the voice did to the length. The one implementation behind
 * "retarget --speak" and a spoken template fill.
 */
import type { Runtime } from '../../runtime';
import type { Transcriber } from '../speech/types';
import { type Speaker, type VoiceLine } from '../voice/index';
import type { PriceItem } from '../wallet';
import { type RetargetInput, type RetargetOutput, type RetargetPlan } from './index';
import { type Sentences } from './takes';
import { type VoiceWords } from './words';
export declare const VOICE_FILE = "assets/voice.m4a";
export declare const WORDS_FILE = "assets/voice.words.json";
export interface SpokenRetarget {
    result: RetargetOutput;
    lines: VoiceLine[];
    words?: VoiceWords;
    notes: string[];
}
export interface SpeakOptions {
    input: Omit<RetargetInput, 'spoken' | 'wordsFile'>;
    outDir: string;
    speaker: Speaker;
    transcriber?: Transcriber;
    language?: string;
    /** A beat keeps its reference length when its line is shorter (RetargetInput.spoken.hold). */
    hold?: boolean;
    /** Preserve long silent reference holds between phrases; otherwise a take stays continuous. */
    keepPauses?: boolean;
    /** A line that would run over its beat is sped up by at most this much (1.12: hardly heard); undefined: never. */
    fitTempo?: number;
}
/**
 * The lines a plan has spoken, as the voice says them: without their marks (marks.ts; retarget draws them), in their
 * spoken form. dialogue: the beats the person of a clip says, which the voice leaves out ("": not spoken).
 */
export declare const spokenLinesOf: (plan: RetargetPlan, dialogue?: readonly number[]) => string[];
/** The sentences of a plan's "narration" over the lines the voice says; undefined without one. Throws what keeps them from fitting. */
export declare const narrationOf: (plan: RetargetPlan, spoken: readonly string[]) => Sentences | undefined;
/** What speaking a plan costs with popost.ai (free quotes): nothing when a speaker of the user's own speaks its voice. */
export declare const spokenPrice: (rt: Runtime, plan: RetargetPlan, dialogue?: readonly number[]) => Promise<PriceItem[]>;
export declare const speakRetarget: (rt: Runtime, o: SpeakOptions) => Promise<SpokenRetarget>;
