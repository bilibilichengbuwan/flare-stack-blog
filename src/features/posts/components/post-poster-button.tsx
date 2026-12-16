import { useRouteContext } from "@tanstack/react-router";
import { ImageDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getPublicImageSrc,
  PUBLIC_IMAGE_WIDTH,
} from "@/features/media/utils/media.utils";
import type { PostWithToc } from "@/features/posts/schema/posts.schema";
import { formatPublicPostDate } from "@/features/posts/utils/format-public-post-date";
import { splitGraphemes } from "@/lib/text-graphemes";
import { plateCharacter } from "./post-card";
import { m } from "@/paraglide/messages";

const WIDTH = 1080;
const HEIGHT = 1440;
const PAD = 72;
const FONT = `"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;

/**
 * Wraps text to a width, character by character, at most `maxLines`
 * lines. Characters are grapheme clusters, so an emoji sequence is
 * never split across lines or cut in half by the ellipsis.
 */
function wrapLines(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): Array<string> {
  const lines: Array<string> = [];
  let line = "";
  let overflowed = false;
  for (const char of splitGraphemes(text.replace(/\s+/g, " ").trim())) {
    if (context.measureText(line + char).width > maxWidth && line) {
      lines.push(line);
      line = char.trimStart();
      if (lines.length === maxLines) {
        overflowed = true;
        break;
      }
    } else {
      line += char;
    }
  }
  if (!overflowed && line) {
    if (lines.length < maxLines) lines.push(line);
    else overflowed = true;
  }
  if (overflowed) {
    const clusters = splitGraphemes(lines[maxLines - 1]!);
    while (
      clusters.length &&
      context.measureText(`${clusters.join("")}…`).width > maxWidth
    ) {
      clusters.pop();
    }
    lines[maxLines - 1] = `${clusters.join("")}…`;
  }
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** Draws the image into the box, cropped to fill it. */
function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.max(width / image.width, height / image.height);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.drawImage(
    image,
    (image.width - sourceWidth) / 2,
    (image.height - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    x,
    y,
    width,
    height,
  );
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath();
  // Older Safari has no roundRect; the same corners drawn with arcs
  // keep the poster working there instead of failing outright.
  if (typeof context.roundRect === "function") {
    context.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.arcTo(x + width, y, x + width, y + r, r);
  context.lineTo(x + width, y + height - r);
  context.arcTo(x + width, y + height, x + width - r, y + height, r);
  context.lineTo(x + r, y + height);
  context.arcTo(x, y + height, x, y + height - r, r);
  context.lineTo(x, y + r);
  context.arcTo(x, y, x + r, y, r);
  context.closePath();
}

/**
 * Draws a Post as a share poster: its cover, title and summary over a wash
 * of the site hue, the author and the address at its foot. A cover that
 * cannot be drawn (another origin without CORS) gives way to the title's
 * first character on the accent.
 */
async function drawPoster(
  post: Exclude<PostWithToc, null>,
  url: string,
  site: { title: string; author: string; hue: number },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d context");
  const { hue } = site;
  const accent = `hsl(${hue} 62% 52%)`;
  const ink = `hsl(${hue} 24% 16%)`;
  const muted = `hsl(${hue} 14% 42%)`;

  const wash = context.createLinearGradient(0, 0, 0, HEIGHT);
  wash.addColorStop(0, `hsl(${hue} 62% 95%)`);
  wash.addColorStop(1, `hsl(${hue} 52% 88%)`);
  context.fillStyle = wash;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = accent;
  context.fillRect(0, 0, WIDTH, 14);

  // The head: the site's name, and the Post's date.
  context.fillStyle = ink;
  context.font = `700 34px ${FONT}`;
  context.textBaseline = "alphabetic";
  context.fillText(site.title, PAD, 92);
  const date = formatPublicPostDate(post.publishedAt);
  context.fillStyle = muted;
  context.font = `400 28px ${FONT}`;
  context.textAlign = "right";
  context.fillText(date, WIDTH - PAD, 92);
  context.textAlign = "left";

  // The cover, or the title's first character on the accent.
  const coverY = 128;
  const coverHeight = 520;
  const cover = post.cover
    ? await loadImage(
        getPublicImageSrc(post.cover.url, PUBLIC_IMAGE_WIDTH.cover * 2),
      )
    : null;
  context.save();
  roundedRect(context, PAD, coverY, WIDTH - PAD * 2, coverHeight, 36);
  context.clip();
  if (cover) {
    drawCover(context, cover, PAD, coverY, WIDTH - PAD * 2, coverHeight);
  } else {
    const fill = context.createLinearGradient(
      PAD,
      coverY,
      WIDTH - PAD,
      coverY + coverHeight,
    );
    fill.addColorStop(0, `hsl(${hue} 62% 58%)`);
    fill.addColorStop(1, `hsl(${hue} 62% 42%)`);
    context.fillStyle = fill;
    context.fillRect(PAD, coverY, WIDTH - PAD * 2, coverHeight);
    context.fillStyle = "rgb(255 255 255 / 0.92)";
    context.font = `800 300px ${FONT}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(
      plateCharacter(post.title),
      WIDTH / 2,
      coverY + coverHeight / 2 + 12,
    );
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
  }
  context.restore();

  // The title and the summary.
  let y = coverY + coverHeight + 104;
  context.fillStyle = ink;
  context.font = `800 58px ${FONT}`;
  for (const line of wrapLines(context, post.title, WIDTH - PAD * 2, 3)) {
    context.fillText(line, PAD, y);
    y += 76;
  }
  if (post.summary) {
    y += 18;
    context.fillStyle = muted;
    context.font = `400 31px ${FONT}`;
    for (const line of wrapLines(context, post.summary, WIDTH - PAD * 2, 3)) {
      context.fillText(line, PAD, y);
      y += 48;
    }
  }

  // The foot: the author, then the address on the accent band.
  const bandY = HEIGHT - 190;
  context.fillStyle = ink;
  context.font = `700 32px ${FONT}`;
  context.fillText(site.author, PAD, bandY - 44);
  context.fillStyle = accent;
  context.fillRect(0, bandY, WIDTH, HEIGHT - bandY);
  context.fillStyle = "white";
  context.font = `600 30px ${FONT}`;
  context.fillText(site.title, PAD, bandY + 66);
  context.font = `400 25px ui-monospace, monospace`;
  const address = url.replace(/^https?:\/\//, "");
  const addressLines = wrapLines(context, address, WIDTH - PAD * 2, 2);
  addressLines.forEach((line, index) => {
    context.fillText(line, PAD, bandY + 116 + index * 38);
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no blob"))),
      "image/png",
    );
  });
}

/** Saves a Post as a share poster picture (Theme Recipe, poster: "on"). */
export function PostPosterButton({
  post,
  url,
}: {
  post: Exclude<PostWithToc, null>;
  url: string;
}) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");

  const save = async () => {
    setState("working");
    try {
      const blob = await drawPoster(post, url, {
        title: siteConfig.title,
        author: siteConfig.author,
        hue: siteConfig.primaryHue,
      });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = `${post.slug}-poster.png`;
      link.click();
      URL.revokeObjectURL(href);
      setState("idle");
    } catch {
      setState("failed");
      window.setTimeout(() => setState("idle"), 2400);
    }
  };

  return (
    <Button
      variant="plain"
      icon={<ImageDown size={16} aria-hidden="true" />}
      disabled={state === "working"}
      onClick={() => void save()}
    >
      {state === "working"
        ? m.theme_ethereal_poster_generating()
        : state === "failed"
          ? m.theme_ethereal_poster_failed()
          : m.theme_ethereal_poster()}
    </Button>
  );
}
