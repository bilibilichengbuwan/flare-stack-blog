/**
 * Text cut the way a reader sees it: by grapheme cluster, never by
 * UTF-16 code unit. Slicing by code unit splits a surrogate pair and
 * renders �, and slicing by code point still breaks an emoji built
 * from several — a family joined with zero-width joiners, a flag, a
 * skin tone — into pieces. The typewriter, the excerpts and the
 * initials all cut through here.
 *
 * `Intl.Segmenter` does the clustering where it exists; where it does
 * not (an older browser, a runtime without it), code points are the
 * fallback: an emoji sequence may come apart, but nothing renders as
 * �.
 */

let segmenter: Intl.Segmenter | null | undefined;

function graphemeSegmenter(): Intl.Segmenter | null {
  if (segmenter !== undefined) return segmenter;
  try {
    segmenter =
      typeof Intl !== "undefined" && "Segmenter" in Intl
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : null;
  } catch {
    segmenter = null;
  }
  return segmenter;
}

/** `text` as the characters a reader counts: one entry per grapheme cluster. */
export function splitGraphemes(text: string): Array<string> {
  if (!text) return [];
  const active = graphemeSegmenter();
  if (!active) return Array.from(text);
  return Array.from(active.segment(text), (part) => part.segment);
}

/** The first character of `text` as a reader counts it; `""` for empty text. */
export function firstGrapheme(text: string): string {
  return splitGraphemes(text)[0] ?? "";
}

/**
 * `text` cut after `max` grapheme clusters, with `ellipsis` marking
 * the cut. Text that fits comes back whole, and the cut never leaves
 * half an emoji behind.
 */
export function truncateGraphemes(
  text: string,
  max: number,
  ellipsis = "…",
): string {
  const clusters = splitGraphemes(text);
  if (clusters.length <= max) return text;
  return `${clusters.slice(0, max).join("")}${ellipsis}`;
}
