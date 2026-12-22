import type { Runtime } from '../../runtime';
export declare const createThumbnails: (rt: Runtime, dir: string) => {
    get: (frame: number, current: number) => Promise<Buffer>;
    close: () => Promise<void>;
};
