/** Small helpers of the BYOK channel: dotted paths, `{name}` templates, file-name MIME types, the mock model list. */
import type { Runtime } from '../runtime';
import { type ModelRow } from './base';
export type TemplateValues = {
    prompt: string;
    model: string;
    aspect: string;
    count: number;
    refs: string;
    baseUrl: string;
};
/** Value at a dotted path such as `a.b.0.c`; `undefined` when any step is missing. */
export declare const getPath: (obj: unknown, dotted: string) => unknown;
/** Replaces every `{name}` in strings, recursively through lists and objects. */
export declare const fillTemplate: (value: unknown, values: Record<string, unknown>) => unknown;
/** Python `mimetypes.guess_type(path)[0] or "image/png"`. */
export declare const imageMimeByName: (name: string) => string;
/** Model rows of a mock fixture: `imageModels` (`value`, `credits`) and the platform-shaped `models` (`id`, `creditsPerImage`). */
export declare const customMockModels: (rt: Runtime, modelsPath: unknown, mockDir: string | null) => Promise<ModelRow[]>;
