/** Small DOM helpers of the shell: element creation and the few line icons it uses. */
export interface Props {
    class?: string;
    id?: string;
    text?: string;
    title?: string;
    style?: string;
    attrs?: Readonly<Record<string, string>>;
    data?: Readonly<Record<string, string>>;
    on?: Readonly<Partial<Record<string, (e: Event) => void>>>;
}
export declare const h: <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, children?: readonly (Node | string)[]) => HTMLElementTagNameMap[K];
/** 16x16 line icons, drawn with the current text colour. */
declare const ICONS: {
    readonly film: "M2 2h12v12H2zM5 2v12M11 2v12M2 6h3M2 10h3M11 6h3M11 10h3";
    readonly media: "M2 2h12v12H2zM2 12l4-5 4 4 2-2 2 3M5 4h.1";
    readonly text: "M2 3h12M8 3v11M5 14h6";
    readonly layers: "M1 5l7-4 7 4-7 4-7-4M1 8l7 4 7-4M1 11l7 4 7-4";
    readonly code: "M5 3 1 8l4 5M11 3l4 5-4 5M9 2 7 14";
    readonly checks: "M8 1l6 2v5c0 4-6 7-6 7S2 12 2 8V3l6-2M5 8l2 2 4-4";
    readonly first: "M4 3v10M12 3.5 6 8l6 4.5z";
    readonly last: "M12 3v10M4 3.5 10 8l-6 4.5z";
    readonly play: "M5 3l8 5-8 5z";
    readonly pause: "M5.5 3v10M10.5 3v10";
    readonly undo: "M6 3.5 3 6.5l3 3M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7";
    readonly redo: "M10 3.5l3 3-3 3M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9";
    readonly remove: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5M7 7v4M9 7v4";
    readonly addText: "M2 3.5h7M5.5 3.5V12M11.5 8v5M9 10.5h5";
    readonly duplicate: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7";
    readonly render: "M2.5 3.5h11v9h-11zM7 6l3 2-3 2z";
    readonly compare: "M2 2h12v12H2zM8 2v12M4 6h2M10 10h2";
    readonly layout: "M2 2h12v12H2zM5.5 2v12M10.5 2v12";
    readonly history: "M2 2v4h4M2 6a6 6 0 1 1 0 4M8 4v4l3 2";
    readonly theme: "M8 1a7 7 0 1 0 7 7A5 5 0 0 1 8 1z";
    readonly language: "M1 3h8M5 1v2M3 3c0 4 3 6 6 7M8 3c0 4-3 6-7 7M9 14l3-8 3 8M10 11h4";
    readonly download: "M8 1v9M4 6l4 4 4-4M2 11v3h12v-3";
    readonly external: "M9 2h5v5M14 2 7 9M6 2H2v12h12v-4";
    readonly cloud: "M4 12a3 3 0 0 1-1-5.8A5 5 0 0 1 12 5a3.5 3.5 0 0 1 0 7M8 14V7M5.5 9.5 8 7l2.5 2.5";
    readonly refresh: "M13 2v4H9M13 6a5.5 5.5 0 1 0 .2 5";
    readonly close: "M3.5 3.5l9 9M12.5 3.5l-9 9";
    readonly lock: "M4 7.5h8v6H4zM5.8 7.5V5.4a2.2 2.2 0 0 1 4.4 0v2.1";
};
export type IconName = keyof typeof ICONS;
export declare const icon: (name: IconName) => SVGSVGElement;
/** left and width of the frames start .. end-1 on a track of total frames, in percent. */
export declare const placeSpan: (el: HTMLElement, start: number, end: number, total: number) => HTMLElement;
/** A position on the boundary before frame f, in percent. */
export declare const placeAt: (el: HTMLElement, f: number, total: number) => HTMLElement;
/** A box given as fractions of the canvas, in percent of its container. */
export declare const placeBox: (el: HTMLElement, box: readonly number[]) => HTMLElement;
export {};
