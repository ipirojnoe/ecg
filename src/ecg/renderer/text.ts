import type { EcgLayout } from '../layout';

/** Same family as `--font-base` in tokens.css; the canvas cannot read CSS variables. */
export const CANVAS_FONT_FAMILY = "'Ubuntu derivative ECG Trainer', system-ui, sans-serif";

/** Phone-sized canvas: short header and a thinner trace, or a QRS of 3 px would be a blot. */
export const isNarrow = (layout: EcgLayout): boolean => layout.plotWidth < 480;
