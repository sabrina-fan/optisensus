/**
 * One voice per speaker through the generated clips of a video when nobody gave the speaker a voice. The first clip in
 * which a speaker speaks natively, alone, is the speaker's voice clip: it is made before the speaker's other clips, its
 * speech becomes the speaker's registered voice (native-reference, cut from the clip: voice/sample.ts), and every later
 * clip of theirs that is made from references takes that sample as its reference sound. So a host, on camera or heard
 * over the pictures, keeps the voice the model gave them in the first clip instead of a new one in each clip, and no
 * separate speech service is added. Frame modes that cannot carry a registered voice stop before generation.
 * A voice the user gave (an upload) or named (a catalog voice registered with the user's words) is the reference of
 * every speaking clip of that speaker instead; a catalog voice the agent picked is refused here. The narration of a
 * video's other spans speaks with the same voice (voice/narration.ts).
 */
import type { Runtime } from '../../runtime';
import { type VoiceProfile } from '../voice/profile';
import { type SentSpeech, type VisibleSpeech } from './speech';
interface Speaking {
    file: string;
    speech?: VisibleSpeech | SentSpeech;
}
export interface VoiceClips {
    /** speaker -> the clip whose voice becomes theirs */
    readonly clipOf: ReadonlyMap<string, string>;
    /** request file -> the speakers whose voice clip it waits for */
    readonly waits: ReadonlyMap<string, readonly string[]>;
}
/**
 * The voice clips of a list of requests in the order they are made. canCarry tells a request that can take a reference
 * sound (a clip made from references, not from frames): a speaker gets a voice clip only when a later clip of theirs
 * can carry its voice. Speakers in `registered` already have a voice and need none.
 */
export declare const planVoiceClips: <R extends Speaking>(order: readonly R[], registered: ReadonlySet<string>, canCarry: (r: R) => boolean) => VoiceClips;
/**
 * The registered voices a natively speaking clip takes as reference sounds, in the order its speakers speak. A person
 * who speaks in a clip speaks natively whatever voice the project registered: the registered voice is the reference of
 * the voice where it can be one (a clip made from references); a clip made from frames takes no reference sounds and
 * must carry the registered reference; unsupported frame modes are reported before paid generation. The registered
 * voice is an upload, a native take or a catalog voice the user named (its preview is the reference sound); a catalog
 * voice registered without the user's words is refused, because AI clips keep the model's own voice by default.
 */
export declare const clipVoices: (rt: Runtime, dir: string, r: Speaking, fromFrames: boolean, notes: string[]) => Promise<{
    id: string;
    profile: VoiceProfile;
}[]>;
/** The voice clips a request still waits for: those of its speakers whose voice clip was not reached yet (settled). */
export declare const voiceClipsAwaited: (plan: VoiceClips, file: string, settled: ReadonlySet<string>) => string[];
/**
 * Makes the voice of a made clip the registered voice of the speakers it is the voice clip of, and returns them: they
 * are settled, with a voice or without. A clip without usable speech (no sound, under two seconds of it) gives no
 * voice: retain the paid clip and report the gap before any dependent clip is submitted.
 */
export declare const adoptClipVoice: (rt: Runtime, dir: string, plan: VoiceClips, file: string, notes: string[]) => Promise<string[]>;
export {};
