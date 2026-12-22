/**
 * `image edit --file in --out out [...]`: crop, rotate, flip, resize and convert one picture into a new file, so that
 * nobody builds a scratch page (or looks for ImageMagick, Pillow or sharp) to cut a region out or to look at a detail
 * enlarged. The source file is never changed.
 */
import type { ParsedArgs } from '../args';
import type { Runtime } from '../runtime';
/** The result object the command prints. Throws the expected failures (`ValueError`, a missing file, not a picture). */
export declare const editFile: (rt: Runtime, args: ParsedArgs) => Promise<Record<string, unknown>>;
