/** The largest sound file the page fetches and decodes itself: effects and songs, never a clip. */
export declare const PAGE_DECODE_BYTES: number;
/** video: the file is a clip of the project, whatever its name, so the page never downloads it for a waveform. */
export declare const waveform: (file: string, video: boolean) => Promise<number[] | null>;
/**
 * Watches the sound bars of the lanes (elements with data-wave, the file of the sound) and draws each one's waveform
 * once it is in view. watch() is called after every rebuild of the lanes; footage: the files of the project's clips.
 */
export declare const mountWaves: (lanes: HTMLElement) => {
    watch: (footage: ReadonlySet<string>) => void;
};
