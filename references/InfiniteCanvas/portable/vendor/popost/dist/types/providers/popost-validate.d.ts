import type { Runtime } from '../runtime';
import type { ModelRow, Ref } from './base';
export declare const MAX_IMAGES_PER_REQUEST = 8;
export declare const MAX_REFERENCE_IMAGES = 10;
/** `row` is the model's live capabilities; `null` checks only the platform's own limits (dry-run, no model known). */
export declare const validateRequest: (rt: Runtime, row: ModelRow | null, aspect: string, count: number, refs: readonly Ref[]) => Promise<void>;
