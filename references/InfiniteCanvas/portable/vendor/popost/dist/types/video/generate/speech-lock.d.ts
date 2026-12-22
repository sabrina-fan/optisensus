import type { Runtime } from '../../runtime';
import type { Problem, Resolved } from '../types';
/** A visible speaker cannot silently acquire an unrelated voice or a different source-time mapping. */
export declare const checkSpeechLocks: (rt: Runtime, dir: string, r: Resolved) => Promise<Problem[]>;
