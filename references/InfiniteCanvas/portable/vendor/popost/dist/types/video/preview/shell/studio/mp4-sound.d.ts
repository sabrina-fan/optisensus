/**
 * The sound of a part of an MP4 or MOV file, read without downloading the file. A clip with its own sound is one video
 * file of many megabytes of which the sound is a small share, and the player needs only the seconds the timeline uses.
 * The file's index (moov) says where every piece of sound lies; those bytes are read with ranged requests and put
 * together as an AAC stream (ADTS) that a browser decodes like any sound file.
 *
 * Answers undefined for what it does not read, and the caller then fetches the whole file as before: sound that is not
 * AAC, a fragmented file, an index it cannot follow, sound in more pieces than is worth asking for one by one.
 *
 * The index is read once for a file (mp4Index) and serves every part of it: a long sound is read in parts as the
 * playhead moves (audio.ts), and each of them asks for its own frames only.
 */
/** Reads `length` bytes of the file from `offset`; fewer where the file ends. */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;
export interface PartSound {
    /** A sound file of the part, as a browser decodes it (here: its AAC frames, each with an ADTS header). Empty where the file has no sound there. */
    bytes: Uint8Array;
    /** Where its first sample is in the file's sound, in seconds. */
    start: number;
    /** The length of the file's whole sound, in seconds. */
    length: number;
}
/** What was read of a file once, by which any part of its sound is then found: the reads of a part are its sound only. */
export interface SoundIndex {
    /** The length of the file's whole sound, in seconds. */
    length: number;
    /** The sound between `from` and `to` (seconds of the file), or undefined where the file has to be fetched whole. */
    part(read: ReadRange, from: number, to: number): Promise<PartSound | undefined>;
}
interface Sample {
    offset: number;
    size: number;
    time: number;
}
interface Span {
    offset: number;
    end: number;
    samples: Sample[];
}
/** The spans of the file to read for these samples: pieces that lie close together in one span. */
export declare const spansOf: (samples: readonly Sample[]) => Span[];
/** The index of an MP4 or MOV file with AAC sound, or undefined where this reader does not apply. */
export declare const mp4Index: (read: ReadRange) => Promise<SoundIndex | undefined>;
/** The sound of the file between `from` and `to` (seconds of the file), or undefined where this reader does not apply. */
export declare const mp4Sound: (read: ReadRange, from: number, to: number) => Promise<PartSound | undefined>;
export {};
