import type { Runtime } from '../../runtime';
import { type ClipMusicException } from '../music/provenance';
import { type ClipMusicBasis, type ModeContext, type SoundMode } from '../sound/modes';
import type { VoiceProfile } from '../voice/profile';
/** What a request needs here: its file, its prompt's sound fields and its speech. */
interface Asked {
    file: string;
    sound?: SoundMode;
    clipMusic?: ClipMusicBasis;
    speech?: unknown;
}
/** A clip of the run that carries music under a recorded exception: shown to the user with the price. */
export interface ClipMusicUse {
    file: string;
    basis: ClipMusicBasis;
    means: string;
    why: string;
}
export interface ClipSound {
    /** The exceptions the project's music plan records. */
    exceptions: readonly ClipMusicException[];
    /** The mode of a request, or undefined for a picture, or for a strict re-make whose request names none. */
    modeOf: (r: Asked & {
        file: string;
    }) => SoundMode | undefined;
    /** The exception under which a clip may carry music (its request's, else the plan's for it or for all). */
    basisOf: (r: Asked) => ClipMusicBasis | undefined;
    /** The end of a clip's prompt for its mode. */
    tailOf: (r: Asked, mode: SoundMode) => string;
    /** The clips of these requests that carry music under an exception. */
    uses: (requests: readonly Asked[]) => ClipMusicUse[];
    /** What the run says about the sound of its clips (notes of materials). */
    notes: string[];
}
/**
 * The sound of a run. strict: a strict re-make of a reference keeps the sound its contract plans, so the modes apply
 * only where a request names one. clips: the run makes or has clips. modes: what the reading says (narrated, ambience).
 */
export declare const clipSoundOf: (rt: Runtime, dir: string, o: {
    strict: boolean;
    clips: boolean;
    modes?: ModeContext;
}) => Promise<ClipSound>;
/** Takes the sound track out of a clip, in place (the pictures are copied as they are). */
export declare const stripSound: (rt: Runtime, clip: string) => Promise<true>;
/**
 * The voice samples of a clip's speakers (voice/sample.ts), as paths in the project, with the speakers that have one.
 * A missing or unusable registered sample is a capability gap; never discard it and generate another voice.
 */
export declare const speakerSamples: (rt: Runtime, dir: string, file: string, refs: readonly {
    id: string;
    profile: VoiceProfile;
}[], notes: string[]) => Promise<{
    ids: string[];
    samples: string[];
}>;
export {};
