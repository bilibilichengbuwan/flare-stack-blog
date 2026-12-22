import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/use-motion";

/**
 * New Year fireworks over the home page only (the shell mounts this
 * while the seasonal red home is on, 1 Dec 2026 – 15 Jan 2027; it
 * stops itself after that, and deleting this file, its use in
 * ethereal-shell.tsx and the .ethereal-fireworks / [data-new-year]
 * rules removes it sooner).
 *
 * A fixed canvas that takes no pointer: a shell rises every second or
 * so and bursts into gold, warm-red and the odd pale-teal sparks.
 * Particle counts stay modest, the loop pauses while the tab is
 * hidden, and a reader who asked for less motion gets no fireworks.
 * Tapping empty space on the page launches one toward the tap.
 *
 * Low-end relief (2026-12-22): phones and weak devices get fewer,
 * sparser shells at 1x resolution, and the loop stops entirely once
 * the reader has scrolled past the first screen — the show belongs
 * to the hero, and running it under the article list only costs
 * frames on exactly the devices that have none to spare.
 */
const COLORS = [
  "oklch(0.82 0.13 80)", // gold
  "oklch(0.72 0.17 32)", // warm red
  "oklch(0.9 0.03 85)", // warm white
  "oklch(0.82 0.13 80)",
  "oklch(0.78 0.09 190)", // pale teal, sparingly
];

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  ttl: number;
  size: number;
  color: string;
}

interface Rocket {
  x: number;
  y: number;
  vy: number;
  targetY: number;
  color: string;
}

export function Fireworks() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    // Phones (coarse pointer), few-core or low-memory devices, and
    // data-saver readers get the light show.
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    const lowPower =
      window.matchMedia("(pointer: coarse)").matches ||
      (navigator.hardwareConcurrency || 8) <= 4 ||
      (nav.deviceMemory !== undefined && nav.deviceMemory <= 4) ||
      nav.connection?.saveData === true;
    const maxParticles = lowPower ? 160 : 380;
    const maxRockets = lowPower ? 2 : 3;

    let width = 0;
    let height = 0;
    let sparks: Array<Spark> = [];
    let rockets: Array<Rocket> = [];
    let frame = 0;
    let previous = performance.now();
    let nextLaunch = previous + 500;
    let running = true;
    let pastHero = false;

    const resize = () => {
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        lowPower ? 1 : 1.75,
      );
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const burst = (x: number, y: number, color: string) => {
      const count = lowPower
        ? 24 + Math.floor(Math.random() * 16)
        : 46 + Math.floor(Math.random() * 30);
      for (let i = 0; i < count && sparks.length < maxParticles; i++) {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.12;
        const speed = 60 + Math.random() * 150;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          ttl: 1.1 + Math.random() * 0.9,
          size: 1.2 + Math.random() * 1.4,
          color,
        });
      }
    };

    const launch = (x?: number, targetY?: number) => {
      rockets.push({
        x: x ?? width * (0.15 + Math.random() * 0.7),
        y: height + 6,
        vy: -(height * 0.85 + Math.random() * height * 0.25),
        targetY: targetY ?? height * (0.16 + Math.random() * 0.3),
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      });
    };

    const onTap = (event: PointerEvent) => {
      if (pastHero) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("a, button, input, textarea, select, [role='button']")
      ) {
        return;
      }
      launch(event.clientX, Math.max(60, event.clientY));
    };
    window.addEventListener("pointerdown", onTap);

    const draw = (now: number) => {
      if (!running || pastHero) return;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      context.clearRect(0, 0, width, height);

      if (now >= nextLaunch && rockets.length < maxRockets) {
        launch();
        nextLaunch =
          now +
          (lowPower ? 1700 + Math.random() * 1300 : 950 + Math.random() * 900);
      }

      rockets = rockets.filter((rocket) => {
        rocket.y += rocket.vy * delta;
        rocket.vy += 260 * delta;
        context.globalAlpha = 0.9;
        context.fillStyle = rocket.color;
        context.beginPath();
        context.arc(rocket.x, rocket.y, 2, 0, Math.PI * 2);
        context.fill();
        if (rocket.y <= rocket.targetY || rocket.vy >= -40) {
          burst(rocket.x, rocket.y, rocket.color);
          return false;
        }
        return true;
      });

      sparks = sparks.filter((spark) => {
        spark.life += delta;
        if (spark.life >= spark.ttl) return false;
        spark.vy += 120 * delta;
        spark.vx *= 1 - 0.55 * delta;
        spark.vy *= 1 - 0.25 * delta;
        spark.x += spark.vx * delta;
        spark.y += spark.vy * delta;
        const fade = 1 - spark.life / spark.ttl;
        context.globalAlpha = fade * 0.95;
        context.fillStyle = spark.color;
        context.beginPath();
        context.arc(spark.x, spark.y, spark.size * fade + 0.4, 0, Math.PI * 2);
        context.fill();
        return true;
      });
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(frame);
      } else if (!running) {
        running = true;
        previous = performance.now();
        if (!pastHero) frame = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Past the first screen the show stops: clear the canvas and drop
    // the loop; scrolling back to the hero resumes it.
    const onScroll = () => {
      const past = window.scrollY > window.innerHeight * 0.95;
      if (past === pastHero) return;
      pastHero = past;
      if (past) {
        cancelAnimationFrame(frame);
        sparks = [];
        rockets = [];
        context.clearRect(0, 0, width, height);
      } else if (running) {
        previous = performance.now();
        nextLaunch = previous + 400;
        frame = requestAnimationFrame(draw);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // Let the first paint settle before the first shell goes up.
    const start = window.setTimeout(() => {
      if (!pastHero) frame = requestAnimationFrame(draw);
    }, 450);

    return () => {
      running = false;
      window.clearTimeout(start);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onTap);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reducedMotion]);

  return (
    <canvas ref={canvasRef} className="ethereal-fireworks" aria-hidden="true" />
  );
}
