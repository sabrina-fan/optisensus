/**
 * Which failures the Python workflow commands caught. `ValueError`, `KeyError` and OS errors were printed as
 * `{"ok": false, "error": …}` with exit code 2; anything else (a broken project, a corrupt archive) escaped as a
 * traceback with exit code 1, which here is the generic handler in `main.ts`.
 */
import { KeyError, OsError, ValueError } from '../core/errors';
export { KeyError, OsError, ValueError };
/** `(ValueError, OSError, KeyError)` of the Python CLI, plus what replaces JSONDecodeError and PIL's image errors. */
export declare const isExpectedFailure: (error: unknown) => boolean;
/** The text of an expected failure: its message, a file-system error as "file not found: <path>". */
export declare const failureText: (error: unknown) => string;
