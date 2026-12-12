/**
 * 「Ethereal」's own options, stored in Site Config as
 * `theme.options.ethereal.wallpaper`, `.layout` and `.toc`. The first value
 * of each is the default, which a missing or unknown stored value reads as.
 *
 * The design follows AloneNanNan/Halo-Theme-Ethereal (MIT), a Fuwari-style
 * Halo theme; this shell re-implements its layout and interactions for this
 * blog's Theme system rather than porting its templates.
 */

/**
 * How the banner wallpaper stands: filling the home page's first screen, a
 * tall band as 「经典」 has it, or not at all. Inner pages and a Post's page
 * keep a low band in the first two; a focused page a lower one.
 */
export const WALLPAPERS = ["fullscreen", "banner", "off"] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];
export const DEFAULT_WALLPAPER: Wallpaper = "fullscreen";

export function isWallpaper(value: unknown): value is Wallpaper {
  return WALLPAPERS.some((wallpaper) => wallpaper === value);
}

/**
 * The columns of the body from 80rem: the profile card left of the content
 * with the ways into the Posts right of it, or the profile card leading the
 * right column. Below that the body is two columns, then one, either way.
 */
export const LAYOUTS = ["three", "two"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const DEFAULT_LAYOUT: Layout = "three";

export function isLayout(value: unknown): value is Layout {
  return LAYOUTS.some((layout) => layout === value);
}

/**
 * Where the table of contents of a Post stands from 64rem: in a box at the
 * head of the right column, or under the profile card in the left one.
 * Below 64rem the button in the floating column opens it either way.
 */
export const TOC_PLACES = ["right", "left"] as const;
export type TocPlace = (typeof TOC_PLACES)[number];
export const DEFAULT_TOC_PLACE: TocPlace = "right";

export function isTocPlace(value: unknown): value is TocPlace {
  return TOC_PLACES.some((place) => place === value);
}
