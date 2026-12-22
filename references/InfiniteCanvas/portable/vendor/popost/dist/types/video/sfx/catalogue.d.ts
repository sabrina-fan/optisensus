/**
 * The effects catalogue (assets/video/sfx/catalogue.json): free sound effects (CC0) by id, each with the cue names it
 * serves (the names scenes declare, page/contract.ts CUE_NAMES, and a few of its own), its length, the moment in it
 * that meets the event it marks ("sync", seconds from its start), its loudness, and where popost.ai's public storage
 * serves it with the sha256 of its bytes. Read from the installed package through the Runtime; nothing here fetches.
 */
import type { Runtime } from '../../runtime';
export declare const SFX_CATALOGUE = "assets/video/sfx/catalogue.json";
/** Where an effect brought into a project lives, from the project directory: assets/sfx/<id>.<wav|m4a>. */
export declare const SFX_DIR = "assets/sfx";
export interface SfxSound {
    id: string;
    /** The cue names it serves, the first the main one. */
    cues: string[];
    category: string;
    name: string;
    description: string;
    url: string;
    sha256: string;
    bytes: number;
    seconds: number;
    channels: number;
    /** Seconds from the start of the file to the moment that meets the event (a whoosh's middle, a pop's hit). */
    sync: number;
    meets: string;
    peak: number;
    loudness: {
        lufs: number;
        truePeakDb: number;
        tier: string;
    };
    /** The gain (dB) it suits under a voice, besides the mix's own duck. */
    underVoiceDb: number;
    /** The lengths of the events it fits, in seconds: only a sound that spans a move (a whoosh, a riser, typing) has it. */
    fitsSeconds?: [number, number];
    licence: string;
}
export interface SfxCatalogue {
    format: 'popost-video-sfx';
    version: number;
    base: string;
    source: {
        name: string;
        version: string;
        homepage: string;
        commit: string;
        licence: string;
    };
    sounds: SfxSound[];
}
/** The catalogue of the installed package; an error that says so when it is missing or not a catalogue. */
export declare const readSfxCatalogue: (rt: Runtime) => Promise<SfxCatalogue>;
export declare const soundById: (cat: SfxCatalogue, id: string) => SfxSound | undefined;
/** The sounds that serve a cue name and are of a category (either may be left out), in catalogue order. */
export declare const findSounds: (cat: SfxCatalogue, o?: {
    cue?: string;
    category?: string;
}) => SfxSound[];
/** The extension of a sound's file, from its address: ".wav" or ".m4a". */
export declare const extOf: (s: SfxSound) => string;
/** Where a sound goes in a project, from the project directory. */
export declare const effectPath: (s: SfxSound) => string;
/** The ids nearest to a wrong one (same first word), for an error's fix. */
export declare const nearIds: (cat: SfxCatalogue, id: string) => string[];
