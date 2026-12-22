/**
 * Credentials never leave the process: they are read from the environment when a request is sent and are not written
 * anywhere. As a last line of defence, everything a command prints is scrubbed of the values of the environment
 * variables the configuration names (`POPOST_API_KEY` or `auth.envVar`, `$env:NAME` headers).
 */
import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
/** The secret values the configuration can make a command send. */
export declare const secretValues: (rt: Runtime, cfg: JsonRecord) => string[];
/** A copy of `value` with every secret replaced in every string (and key). */
export declare const scrub: <T>(value: T, secrets: readonly string[]) => T;
