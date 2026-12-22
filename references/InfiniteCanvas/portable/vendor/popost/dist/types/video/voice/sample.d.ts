import type { Runtime } from '../../runtime';
import type { VoiceProfile } from './profile';
/** A voice is recognisable from five seconds of speech; ten is the most a sample needs, and what every model's reference sounds allow. */
export declare const SAMPLE_SECONDS: {
    readonly least: 5;
    readonly most: 10;
};
/** The models take reference sounds of two seconds and more. */
export declare const SAMPLE_FLOOR = 2;
/** The reference sounds of one clip together, in seconds: the smallest total among the models, used when the model's own limit is not known here. */
export declare const REFERENCE_TOTAL = 15;
export interface VoiceSample {
    version: 1;
    speaker: string;
    from: 'reference' | 'file' | 'clip' | 'spoken';
    source: string;
    at: number;
    seconds: number;
    referenceSha256: string;
    audioSha256: string;
}
export declare const sampleFile: (id: string) => string;
/** How long each speaker's sample may be when a clip has several: an equal share of the total, SAMPLE_SECONDS.most at most. */
export declare const sampleSecondsFor: (speakers: number, total?: number) => number;
/**
 * Where to cut a sample of `want` seconds from a recording: the start of its longest stretch without a silence of
 * half a second (a clean run of speech), or of the whole recording when it is shorter than that.
 */
export declare const sampleStart: (silences: readonly (readonly [number, number])[], seconds: number, want: number) => {
    at: number;
    seconds: number;
};
/** The sentence that names the reference sounds of a clip's speakers: "host's voice is @audio1; guest's voice is @audio2". */
export declare const VOICE_NAMED: (speakers: readonly string[], first: number) => string;
/** Cuts `seconds` from `at` of a file into the project's sample of a speaker and records it. */
export declare const cutSample: (rt: Runtime, dir: string, profile: VoiceProfile, o: {
    file: string;
    from: VoiceSample["from"];
    at?: number;
    seconds?: number;
}) => Promise<VoiceSample>;
/**
 * The sample of a speaker's registered voice, as a path in the project: the one that is there when it belongs to the
 * registered voice and is no longer than `most`; else a new one cut from the registered reference.
 */
export declare const voiceSample: (rt: Runtime, dir: string, profile: VoiceProfile, most?: number) => Promise<string>;
