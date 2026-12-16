import { createIsomorphicFn } from "@tanstack/react-start";
import { LayoutGrid, List, Palette, Sparkles, Square } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import {
  getStoredItem,
  removeStoredItem,
  setStoredItem,
} from "@/lib/safe-storage";
import { m } from "@/paraglide/messages";

/**
 * What a visitor may restyle from the panel: the hue, the Post list as
 * cards or tiles, the cards' border and shadow, whether their surface
 * follows the hue, and the sakura. Kept in the browser, applied by the
 * shell (ethereal-shell.tsx); `hue: null` is the Site Config hue.
 */
export interface EtherealStyle {
  hue: number | null;
  grid: boolean;
  cardBorder: boolean;
  cardFollow: boolean;
  sakura: boolean;
}

export const DEFAULT_ETHEREAL_STYLE: EtherealStyle = {
  hue: null,
  grid: false,
  cardBorder: true,
  cardFollow: true,
  sakura: false,
};

const STORAGE_KEY = "ethereal-style";

function readStoredStyle(): EtherealStyle {
  try {
    const raw = getStoredItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ETHEREAL_STYLE;
    const stored = JSON.parse(raw) as Partial<EtherealStyle>;
    return {
      hue:
        typeof stored.hue === "number" && stored.hue >= 0 && stored.hue <= 360
          ? stored.hue
          : null,
      grid: stored.grid === true,
      cardBorder: stored.cardBorder !== false,
      cardFollow: stored.cardFollow !== false,
      sakura: stored.sakura === true,
    };
  } catch {
    return DEFAULT_ETHEREAL_STYLE;
  }
}

const getInitialStyle = createIsomorphicFn()
  .server((): EtherealStyle => DEFAULT_ETHEREAL_STYLE)
  .client((): EtherealStyle => readStoredStyle());

/**
 * Runs before first paint, as the colour scheme's script does, so a
 * visitor who restyled the theme never sees the defaults flash: the hue
 * and the card switches the stylesheet reads are on <html> from the
 * first frame. The list form and the sakura are React's, and the style
 * state above already reads the same storage on the client's first
 * render. Built from the same storage key the panel writes.
 */
export const etherealStyleScript = (() => {
  // Stringified into the page, so it cannot import the safe storage;
  // it probes storage itself and lets the defaults paint on refusal.
  function etherealStyleFn(storageKey: string) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const stored = JSON.parse(raw) as Partial<EtherealStyle>;
      const root = document.documentElement;
      if (
        typeof stored.hue === "number" &&
        stored.hue >= 0 &&
        stored.hue <= 360
      ) {
        root.style.setProperty("--fuwari-hue", String(stored.hue));
      }
      root.dataset.etherealCards =
        stored.cardBorder === false ? "flat" : "bordered";
      root.dataset.etherealFollow = stored.cardFollow === false ? "off" : "on";
    } catch {
      // No stored style to apply; the defaults paint.
    }
  }
  return `(${etherealStyleFn.toString()})(${JSON.stringify(STORAGE_KEY)});`;
})();

/** The visitor's style, the stored one from the client's first render. */
export function useEtherealStyle() {
  const [style, setStyle] = useState<EtherealStyle>(getInitialStyle);
  const update = (patch: Partial<EtherealStyle>) => {
    setStyle((current) => {
      const next = { ...current, ...patch };
      // Storage that refuses keeps the choice in memory for the page.
      setStoredItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  const reset = () => {
    removeStoredItem(STORAGE_KEY);
    setStyle(DEFAULT_ETHEREAL_STYLE);
  };
  return { style, update, reset };
}

/**
 * The panel the navbar's palette button opens: appearance (the hue, the
 * list's form, the cards) and effects (the sakura), as Ethereal's display
 * settings group them.
 */
export function StylePanel({
  style,
  siteHue,
  onChange,
  onReset,
}: {
  style: EtherealStyle;
  siteHue: number;
  onChange: (patch: Partial<EtherealStyle>) => void;
  onReset: () => void;
}) {
  const hue = style.hue ?? siteHue;
  return (
    <div
      className="ethereal-style-panel fuwari-popover-motion"
      data-state="open"
      role="dialog"
      aria-label={m.theme_ethereal_style_panel()}
    >
      <h2 className="ethereal-style-heading">
        {m.theme_ethereal_style_appearance()}
      </h2>

      <div className="ethereal-style-row">
        <span className="ethereal-style-label" id="ethereal-hue-label">
          {m.theme_ethereal_style_hue()}
        </span>
        <span className="ethereal-style-value">{hue}</span>
      </div>
      <RangeSlider
        className="ethereal-hue"
        min={0}
        max={360}
        step={1}
        value={hue}
        aria-labelledby="ethereal-hue-label"
        style={{ "--ethereal-panel-hue": hue } as CSSProperties}
        onChange={(event) => onChange({ hue: Number(event.target.value) })}
      />

      <div className="ethereal-style-row">
        <span className="ethereal-style-label" id="ethereal-layout-label">
          {m.theme_ethereal_style_layout()}
        </span>
      </div>
      <SegmentedControl
        className="ethereal-segmented"
        stretch
        aria-labelledby="ethereal-layout-label"
        value={style.grid ? "grid" : "list"}
        onValueChange={(value) => onChange({ grid: value === "grid" })}
        items={[
          {
            value: "list",
            label: (
              <>
                <List size={16} aria-hidden="true" />
                {m.theme_ethereal_style_list()}
              </>
            ),
          },
          {
            value: "grid",
            label: (
              <>
                <LayoutGrid size={16} aria-hidden="true" />
                {m.theme_ethereal_style_grid()}
              </>
            ),
          },
        ]}
      />

      <div className="ethereal-switch-row">
        <Square size={18} aria-hidden="true" />
        <span className="ethereal-switch-text">
          <span className="ethereal-switch-name">
            {m.theme_ethereal_style_card_border()}
          </span>
          <span className="ethereal-switch-hint">
            {m.theme_ethereal_style_card_border_hint()}
          </span>
        </span>
        <Switch
          checked={style.cardBorder}
          aria-label={m.theme_ethereal_style_card_border()}
          onCheckedChange={(checked) => onChange({ cardBorder: checked })}
        />
      </div>
      <div className="ethereal-switch-row">
        <Palette size={18} aria-hidden="true" />
        <span className="ethereal-switch-text">
          <span className="ethereal-switch-name">
            {m.theme_ethereal_style_card_follow()}
          </span>
          <span className="ethereal-switch-hint">
            {m.theme_ethereal_style_card_follow_hint()}
          </span>
        </span>
        <Switch
          checked={style.cardFollow}
          aria-label={m.theme_ethereal_style_card_follow()}
          onCheckedChange={(checked) => onChange({ cardFollow: checked })}
        />
      </div>

      <h2 className="ethereal-style-heading">
        {m.theme_ethereal_style_effects()}
      </h2>
      <div className="ethereal-switch-row">
        <Sparkles size={18} aria-hidden="true" />
        <span className="ethereal-switch-text">
          <span className="ethereal-switch-name">
            {m.theme_ethereal_style_sakura()}
          </span>
          <span className="ethereal-switch-hint">
            {m.theme_ethereal_style_sakura_hint()}
          </span>
        </span>
        <Switch
          checked={style.sakura}
          aria-label={m.theme_ethereal_style_sakura()}
          onCheckedChange={(checked) => onChange({ sakura: checked })}
        />
      </div>

      <Button
        variant="regular"
        className="ethereal-style-reset"
        onClick={onReset}
      >
        {m.theme_ethereal_style_reset()}
      </Button>
    </div>
  );
}
