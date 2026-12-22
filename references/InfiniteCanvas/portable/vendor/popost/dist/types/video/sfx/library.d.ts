import type { Runtime } from '../../runtime';
import type { ReferenceSound } from './extract';
export declare const MINE = "mine-";
export declare const sfxLibraryDir: (rt: Runtime) => string;
/** A kept sound: the receipt it had, its id in the library, and when and under which name and cue it was kept. */
export interface KeptSound extends ReferenceSound {
    kept: {
        at: string;
        name: string;
        from: string;
        cue?: string;
    };
}
/** Copies a candidate (file: absolute, with its receipt) into the library under a name (default: its cue and id). */
export declare const keepSound: (rt: Runtime, file: string, o?: {
    name?: string;
    cue?: string;
}) => Promise<KeptSound>;
/** The sounds of the library, by name; [] without one. */
export declare const keptSounds: (rt: Runtime) => Promise<KeptSound[]>;
/** Brings a kept sound into the project in dir (absolute): assets/sfx/mine/<name>.wav, its receipt, and a material. */
export declare const getKept: (rt: Runtime, dir: string, id: string) => Promise<{
    file: string;
    material?: string;
    added: boolean;
}>;
