import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/use-motion";

/** Petals per 60px of window width, at most this many. */
const MAX_PETALS = 36;

interface Petal {
  x: number;
  y: number;
  size: number;
  fall: number;
  swayPhase: number;
  swaySpeed: number;
  rotation: number;
  spin: number;
  alpha: number;
  tint: number;
}

function newPetal(width: number, height: number, anywhere: boolean): Petal {
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -20,
    size: 6 + Math.random() * 8,
    fall: 24 + Math.random() * 38,
    swayPhase: Math.random() * Math.PI * 2,
    swaySpeed: 0.4 + Math.random() * 0.8,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 1.6,
    alpha: 0.45 + Math.random() * 0.4,
    tint: Math.random(),
  };
}

/**
 * Sakura petals drifting down the page, as Ethereal's effect has them: a
 * canvas over the content and under the navbar, taking no pointer. A
 * reader who asked for less motion gets no petals.
 */
export function Sakura() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    let width = 0;
    let height = 0;
    let petals: Array<Petal> = [];
    let frame = 0;
    let previous = performance.now();

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      // The petals already falling keep falling: a resize (the mobile
      // address bar folding away resizes the window constantly) only
      // clamps them into the new bounds and tops the count up or down,
      // instead of scattering a fresh set across the screen.
      const count = Math.min(MAX_PETALS, Math.round(width / 60));
      for (const petal of petals) {
        petal.x = Math.min(Math.max(petal.x, 0), width);
        petal.y = Math.min(Math.max(petal.y, -20), height + 20);
      }
      while (petals.length < count) petals.push(newPetal(width, height, true));
      petals.length = count;
    };
    resize();
    window.addEventListener("resize", resize);

    let running = !document.hidden;
    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(frame);
      } else if (!running) {
        running = true;
        previous = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const draw = (now: number) => {
      if (!running) return;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      context.clearRect(0, 0, width, height);
      for (const petal of petals) {
        petal.y += petal.fall * delta;
        petal.swayPhase += petal.swaySpeed * delta;
        petal.x += Math.sin(petal.swayPhase) * 18 * delta;
        petal.rotation += petal.spin * delta;
        if (petal.y > height + 20 || petal.x < -30 || petal.x > width + 30) {
          Object.assign(petal, newPetal(width, height, false));
        }
        context.save();
        context.translate(petal.x, petal.y);
        context.rotate(petal.rotation);
        context.fillStyle = `hsla(${338 + petal.tint * 14}, 72%, ${80 + petal.tint * 8}%, ${petal.alpha})`;
        context.beginPath();
        context.ellipse(0, 0, petal.size, petal.size * 0.62, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    if (running) frame = requestAnimationFrame(draw);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reducedMotion]);

  return (
    <canvas ref={canvasRef} className="ethereal-sakura" aria-hidden="true" />
  );
}
