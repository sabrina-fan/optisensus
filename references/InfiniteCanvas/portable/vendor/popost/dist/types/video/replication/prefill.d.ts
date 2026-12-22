import type { Runtime } from '../../runtime';
import { type SpeechFile } from '../describe/speech-kind';
import { type SoundFile } from '../sound/reading';
import { type ReplicationContract } from './contract';
type Audio = ReplicationContract['audio'];
/** A reading file as it was read: its name in the directory, the SHA-256 of its bytes, its contents. */
export interface ReadingFile<T> {
    readonly file: string;
    readonly sha256: string;
    readonly data: T;
}
export interface Reading {
    readonly speech?: ReadingFile<SpeechFile>;
    readonly sound?: ReadingFile<SoundFile>;
}
/** The audio with what the reading established, and those fields by their paths. */
export interface Prefill {
    readonly audio: Audio;
    readonly prefilled: Readonly<Record<string, unknown>>;
}
/** The audio of a new contract with what the reading established (see the file header). */
export declare const prefillAudio: (audio: Audio, reading: Reading) => Prefill;
/**
 * The reading in `dir` when it is of the video whose clock is `source`; else no reading, and why (undefined when the
 * directory has no reading at all).
 */
export declare const readingIn: (rt: Runtime, dir: string, source: {
    fps: number;
    frames: number;
}) => Promise<{
    reading: Reading;
    why?: string;
}>;
export {};
