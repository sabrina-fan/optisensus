/** Default output rate; an explicit target rate is validated separately. */
export declare const HIGH_RATE = 40;
export declare const projectFps: (sourceFps: number) => number;
/** Lock an output specification before converting any shots, events or speech to frames. */
export declare const targetFps: (sourceFps: number, requested?: number) => number;
