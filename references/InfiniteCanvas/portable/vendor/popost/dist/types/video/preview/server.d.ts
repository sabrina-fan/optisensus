import type { Runtime } from '../../runtime';
import { type SourceOptions } from './project';
export interface PreviewOptions extends SourceOptions {
    /** 0 or absent: any free port. */
    port?: number;
    /** Default 127.0.0.1. */
    host?: string;
    /** Edit mode (edit/): routes that change video.json, offered on a loopback address only. */
    edit?: boolean;
    cloud?: boolean;
}
export interface PreviewServer {
    url: string;
    close(): Promise<void>;
}
/** A file or directory the user named that is not what it should be: reported to the user, who can fix it. */
export declare class PreviewInputError extends Error {
    name: string;
}
/** opts: the paths as the user typed them (against rt.cwd). The caller closes the server. */
export declare const startPreview: (rt: Runtime, opts: PreviewOptions) => Promise<PreviewServer>;
