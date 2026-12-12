import { ThumbnailSketch, type SketchBlock } from "./thumbnail-sketch";

const BLOCKS: ReadonlyArray<SketchBlock> = [
  // The banner filling the first screen, a glass bar floating on it.
  [0, 0, 160, 52, "banner", 0],
  [12, 5, 136, 9, "surface", 4.5],
  [16, 8, 5, 3.5, "accent", 1.75],
  [25, 8.5, 16, 2.5, "text", 1.25],
  [66, 8.5, 10, 2.5, "text", 1.25],
  [80, 8.5, 10, 2.5, "text", 1.25],
  [94, 8.5, 10, 2.5, "text", 1.25],
  [138, 8, 3.5, 3.5, "text", 1.75],
  // The introduction centred on it: a heavy title, a line, the socials.
  [48, 22, 64, 7, "surface", 2],
  [58, 32, 44, 3, "surface", 1.5],
  [70, 39, 6, 6, "surface", 3],
  [79, 39, 6, 6, "surface", 3],
  [88, 39, 6, 6, "surface", 3],
  // The ticker astride the banner's lower edge.
  [12, 48, 136, 8, "surface", 4],
  [16, 50.5, 12, 3, "accent", 1.5],
  [32, 51, 22, 2, "text", 1],
  [58, 51, 18, 2, "text", 1],
  [80, 51, 26, 2, "text", 1],
  [110, 51, 20, 2, "text", 1],
  // Three columns: the profile card, the Posts, the widgets.
  [12, 60, 30, 34, "surface", 4],
  [17, 65, 20, 14, "banner", 3],
  [20, 82, 14, 3, "text", 1.5],
  [23, 87, 8, 2, "text", 1],
  [46, 60, 68, 10, "surface", 4],
  [50, 63.5, 10, 3, "accent", 1.5],
  [63, 63.5, 12, 3, "banner", 1.5],
  [78, 63.5, 12, 3, "banner", 1.5],
  [46, 74, 68, 20, "surface", 4],
  [50, 78, 30, 3.5, "text", 1.75],
  [50, 84, 36, 2.5, "text", 1.25],
  [50, 89, 24, 2.5, "text", 1.25],
  [88, 78, 22, 12, "banner", 3],
  [118, 60, 30, 16, "surface", 4],
  [122, 64, 12, 3, "text", 1.5],
  [122, 69, 22, 2.5, "text", 1.25],
  [118, 80, 30, 14, "surface", 4],
  [122, 84, 12, 3, "text", 1.5],
  [122, 89, 22, 2.5, "text", 1.25],
];

/** 「Ethereal」: a full-screen hero under a glass bar, a ticker, three columns of cards. */
export function EtherealThumbnail() {
  return <ThumbnailSketch blocks={BLOCKS} />;
}
