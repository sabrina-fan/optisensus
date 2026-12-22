/**
 * What TEMPLATE.md says of each shot's reading (elements.json, carried into template.json): its layout, the layers to
 * keep, the places to fill with the new subject, the layers dropped, a change in that is an effect of its own and which
 * scene draws it, the captions' style and the marks. Three levels, as the card's budget allows: a few lines per shot,
 * one clause per shot, or the layout alone; an effect of its own and a dropped layer are named at every level, and the
 * looks themselves stay in template.json. Pure.
 */
import type { Template, TemplateShot } from './types';
/** How much the card says of a shot's reading. */
export type ElementsDetail = 'full' | 'short' | 'kinds';
/** The reading of one shot: a clause for the shot's line, and lines under it at the fullest level. picture: how a picture's path is shown. */
export declare const elementsText: (s: TemplateShot, d: ElementsDetail, picture: (p: string) => string) => {
    clause: string;
    lines: string[];
};
/** The lines the card's header adds for a reading: where the looks are, and the shots dropped whole. */
export declare const readingNotes: (tpl: Template) => string[];
