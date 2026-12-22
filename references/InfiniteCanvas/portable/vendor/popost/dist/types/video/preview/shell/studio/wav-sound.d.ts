/**
 * The sound of a part of a WAV file, read without downloading the file. A music or voice track of a minute and a half
 * is 17 MB of plain samples, and the player needs the few seconds around the playhead. The file's first bytes say
 * where the samples are and how they are laid out; the bytes of the part are then one ranged request, and with a
 * header of their own they are a small WAV file that a browser decodes like any other.
 *
 * Answers undefined for what it does not read (compressed sound in a WAV wrapper, a file without a length), and the
 * caller then fetches the whole file.
 */
import type { ReadRange, SoundIndex } from './mp4-sound';
/** The index of a WAV file: its length, and its sound between two places of it. */
export declare const wavIndex: (read: ReadRange) => Promise<SoundIndex | undefined>;
