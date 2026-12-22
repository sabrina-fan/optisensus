import type { Runtime } from '../../runtime';
import type { Editor } from './edit/editor';
import type { PreviewState } from './protocol';
export declare const studioAction: (rt: Runtime, dir: string, editor: Editor, state: PreviewState, path: string, body: Record<string, unknown>) => Promise<unknown>;
