import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import type { RetargetPlan } from '../retarget/index';
export declare const NARRATION_FILE = "production/narration-voice.json";
/** A fill's "voice" that names a speaker instead of a voice: "speaker:host". */
export declare const SPEAKER_VOICE = "speaker:";
/**
 * The voice a speaker's narration is spoken with, and where it comes from: chosen (a catalog voice the user named),
 * clone (of an upload, or of the speaker's speech in their AI clips), given (a voice id registered with the upload),
 * catalog (a catalog voice the agent registered for a narrator who is in no AI clip), fallback (cloning was not
 * possible: reason says why).
 */
export interface NarrationVoice {
    speaker: string;
    voice: string;
    from: 'chosen' | 'clone' | 'given' | 'catalog' | 'fallback';
    reason?: string;
    sources?: string[];
    seconds?: number;
    name?: string;
}
/** The speaker a fill's voice names ("speaker:host" -> host), or undefined for a voice. */
export declare const speakerOfVoice: (voice: string | undefined) => string | undefined;
/** Keeps a speaker's narration voice (one per speaker; the newest wins). */
export declare const recordNarration: (rt: Runtime, dir: string, v: NarrationVoice) => Promise<void>;
/** Forgets a speaker's narration voice: a voice registered for them anew (voice use, voice add) is the one to follow. */
export declare const forgetNarration: (rt: Runtime, dir: string, speaker: string) => Promise<void>;
/** A speaker's narration voice as it stands, without making one: the recorded one, else the voice their profile names. */
export declare const narrationOf: (rt: Runtime, dir: string, speaker: string) => Promise<NarrationVoice | undefined>;
/** What a fill that speaks with this voice says for the delivery notes. */
export declare const narrationNote: (n: NarrationVoice) => string;
/** Who speaks in a generated clip, from its speech receipt (generate/speech.ts): undefined when it has no native speech with sound. */
export declare const clipSpeakers: (rt: Runtime, file: string) => Promise<{
    speakers: string[];
    language?: string;
} | undefined>;
/**
 * The plan as it is spoken (with --speak): a "speaker:<id>" voice becomes that speaker's narration voice, with a note
 * for the delivery notes. Refused: a speaker voice that has no narration voice yet, and a narration whose voice belongs
 * to nobody while people speak in the AI clips the fill uses (the video would have two unrelated voices).
 */
export declare const narrationPlan: <P extends RetargetPlan>(rt: Runtime, dir: string, plan: P, speak: boolean) => Promise<{
    plan: P;
    problems: Problem[];
    notes: string[];
}>;
