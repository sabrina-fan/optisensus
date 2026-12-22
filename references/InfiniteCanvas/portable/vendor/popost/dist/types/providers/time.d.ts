/** Timestamps and sleeping for the providers; time always comes from the runtime. */
import type { Runtime } from '../runtime';
/** Python `time.strftime("%Y%m%d%H%M%S")` in local time. */
export declare const stamp: (date: Date) => string;
/** Python `time.strftime("%Y-%m-%dT%H:%M:%S%z")`: local time with a colon-less offset, e.g. `+0800`. */
export declare const stampWithOffset: (date: Date) => string;
export declare const sleep: (rt: Runtime, ms: number) => Promise<void>;
/** A runtime whose clock reads `date`, to reuse `isoNow` for another instant. */
export declare const atTime: (rt: Runtime, date: Date) => Runtime;
/** A signal that fires after `ms`, or when the runtime's own (the host ending the turn) fires first. */
export declare const timeoutSignal: (rt: Runtime, ms: number) => AbortSignal;
