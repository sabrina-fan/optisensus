/**
 * The side panel's form in edit mode, built from the SOURCE of the selection (its track, cue or segment in
 * video.json), with the resolved values beside where they differ. Allowed values and ranges come from the schema
 * (GET /api/schema) and from the constants of src/presets; nothing here copies them.
 */
import type { PreviewState } from '../../protocol';
import { type FieldCtx } from './fields';
import { type Schemas } from './schema';
import { type Path, type Target } from './source';
export interface FormCtx extends FieldCtx {
    state: PreviewState;
    schema: Schemas;
    /** One operation, as a whole value at path (the form builds it when the parent object is missing). */
    set: (path: Path, value: unknown) => void;
}
/** The form of the selection. */
export declare const editForm: (ctx: FormCtx, target: Target) => HTMLElement;
