import type { Runtime } from '../../runtime';
import type { TextReader } from '../text/types';
/** Where the lines of the last readback are kept, in the project. */
export declare const TEXT_CACHE = "readback.text.json";
/**
 * A reader that takes the lines of every frame whose bytes the last reading read (file) and reads the others with
 * reader, then keeps the lines of this reading's frames, and only those, in file. onKept is told how many frames'
 * lines it took, before the reader starts. Each call is one reading: of a reading done in several calls, file keeps
 * the last call's frames.
 */
export declare const keptReader: (rt: Runtime, file: string, reader: TextReader, onKept?: (kept: number, of: number) => void) => TextReader;
