import type { Runtime } from '../../runtime';
import { type Wallet } from '../wallet';
/**
 * A speaker's registered voice. origin: 'user', a recording the user gave (voice add); 'native', the voice a video model
 * gave the speaker in their first clip (voice-clips.ts); 'preset', a catalog voice (voice use). chosenByUser: the user's
 * words that named a catalog voice. Only then does a preset also condition the speaker's AI clips; a catalog voice the
 * agent picked never does (the clips keep the model's own voice). Files written before the field have none: picked.
 */
export interface VoiceProfile {
    id: string;
    reference: string;
    sha256: string;
    mode: 'audio-first' | 'native-reference';
    providerVoice?: string;
    origin?: 'user' | 'native' | 'preset';
    chosenByUser?: string;
}
/** Whether a profile may be the voice reference of AI clips: an upload, a native take, or a catalog voice the user named. */
export declare const conditionsClips: (p: VoiceProfile) => boolean;
interface Voices {
    version: 1;
    speakers: VoiceProfile[];
}
export declare const readVoices: (rt: Runtime, dir: string) => Promise<Voices>;
export declare const voiceProfile: (rt: Runtime, dir: string, id: string) => Promise<VoiceProfile | undefined>;
export declare const registerVoice: (rt: Runtime, dir: string, id: string, file: string, mode: VoiceProfile["mode"], providerVoice?: string, origin?: NonNullable<VoiceProfile["origin"]>, chosenByUser?: string) => Promise<VoiceProfile>;
/**
 * One shared cloned/preset voice for visible speakers and voice-over; never substitute an unrelated system voice.
 * Word times the synthesizer gave (hosted speech does) are kept beside out as <out>.words.json; returns that path.
 */
export declare const speakProfile: (rt: Runtime, dir: string, id: string, text: string, out: string, wallet?: Wallet) => Promise<{
    words?: string;
}>;
/** Import speech actually produced by the host's selected voice service, preserving its real provenance. */
export declare const completeVoice: (rt: Runtime, dir: string, id: string, text: string, file: string, out: string, tool: string) => Promise<void>;
export {};
