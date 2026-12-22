/**
 * The style of the captions a retarget draws: what the reference's caption lines looked like (text/look.ts) when that
 * was measured: white or coloured letters on a plate, with an outline (and the shadow under it, at its measured offset
 * and softness when those were read), with a shadow, or plain. Without a measurement,
 * or with plain letters whose colour could not be told (the picture behind them kept changing), white letters with a
 * dark outline and a soft shadow, which stay legible on any picture: bare white letters vanish on a white page. The
 * plan's captionColor and captionOutline win over both.
 */
import type { CaptionLook } from '../text/types';
import type { TextStyle } from '../types';
export declare const captionStyle: (look: CaptionLook | undefined, plan: {
    captionColor?: string;
    captionOutline?: string;
}, size: number) => TextStyle;
