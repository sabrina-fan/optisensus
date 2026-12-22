/** Reuse unchanged video measurements across describe, compare and review commands; never trust a path or mtime. */
import type { Runtime } from '../../runtime';
import type { Measure } from '../types';
import { type MeasureOptions } from './index';
/** Cache failure only removes the optimization. The original measurement and all quality checks still run. */
export declare const measureCached: (rt: Runtime, file: string, opts?: MeasureOptions) => Promise<Measure>;
