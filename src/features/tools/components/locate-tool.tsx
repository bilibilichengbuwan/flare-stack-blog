import { Crosshair, Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Estimate,
  estimateLocation,
  haversineKm,
  LOCATE_NODES,
  type LocateNode,
} from "../locate";
import { type Locale, pick } from "./shared";

/**
 * Latency triangulation: time round trips to region-fixed cloud
 * endpoints, turn each latency into a light-speed distance circle,
 * fit the point that satisfies the circles best. All local; a proxy
 * user is located at the proxy exit.
 */

const TIMEOUT_MS = 3500;
const CONCURRENCY = 6;

async function timedFetch(url: string): Promise<number> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const start = performance.now();
  try {
    await fetch(`${url}?t=${Math.random().toString(36).slice(2)}`, {
      mode: "no-cors",
      cache: "no-store",
      credentials: "omit",
      redirect: "manual",
      referrerPolicy: "no-referrer",
      signal: ctrl.signal,
    });
    return performance.now() - start;
  } finally {
    clearTimeout(timer);
  }
}

/** Warm up DNS/TCP/TLS once, then take the best of two timed trips. */
async function measureNode(node: LocateNode): Promise<number | null> {
  try {
    await timedFetch(node.url);
  } catch {
    return null;
  }
  let best: number | null = null;
  for (let i = 0; i < 2; i++) {
    try {
      const ms = await timedFetch(node.url);
      if (best === null || ms < best) best = ms;
    } catch {
      // one failed trip does not kill the node
    }
  }
  return best;
}

/** Coarse continent outlines (lon, lat), drawn as a quiet backdrop. */
const LAND: Array<Array<[number, number]>> = [
  // North + Central America
  [
    [-168, 66],
    [-140, 70],
    [-125, 71],
    [-110, 68],
    [-95, 69],
    [-85, 66],
    [-80, 62],
    [-78, 58],
    [-65, 50],
    [-60, 46],
    [-70, 42],
    [-74, 39],
    [-76, 35],
    [-80, 32],
    [-81, 26],
    [-84, 30],
    [-89, 30],
    [-94, 29],
    [-97, 26],
    [-97, 22],
    [-94, 18],
    [-90, 21],
    [-87, 21],
    [-83, 15],
    [-79, 9],
    [-83, 9],
    [-90, 14],
    [-97, 16],
    [-105, 20],
    [-110, 24],
    [-114, 29],
    [-117, 33],
    [-122, 37],
    [-124, 46],
    [-130, 54],
    [-140, 60],
    [-152, 60],
    [-162, 62],
  ],
  // South America
  [
    [-77, 7],
    [-72, 12],
    [-64, 10],
    [-52, 5],
    [-44, -3],
    [-35, -8],
    [-39, -15],
    [-40, -22],
    [-48, -26],
    [-52, -33],
    [-58, -39],
    [-65, -41],
    [-65, -45],
    [-67, -50],
    [-68, -55],
    [-71, -54],
    [-73, -46],
    [-73, -37],
    [-71, -30],
    [-70, -20],
    [-75, -15],
    [-79, -8],
    [-80, -4],
    [-77, 4],
  ],
  // Africa
  [
    [-6, 35],
    [10, 37],
    [20, 32],
    [32, 31],
    [35, 24],
    [38, 20],
    [43, 12],
    [48, 11],
    [51, 12],
    [48, 5],
    [42, -2],
    [40, -10],
    [36, -20],
    [33, -27],
    [28, -33],
    [20, -35],
    [17, -30],
    [15, -22],
    [13, -12],
    [9, -1],
    [9, 4],
    [-8, 5],
    [-13, 8],
    [-17, 15],
    [-16, 21],
    [-13, 28],
    [-9, 32],
  ],
  // Eurasia
  [
    [-9, 43],
    [-2, 49],
    [0, 51],
    [5, 53],
    [8, 55],
    [8, 57],
    [12, 56],
    [18, 56],
    [21, 60],
    [25, 60],
    [30, 60],
    [28, 66],
    [32, 70],
    [45, 68],
    [60, 69],
    [75, 72],
    [90, 75],
    [105, 77],
    [120, 73],
    [140, 72],
    [160, 70],
    [178, 66],
    [170, 60],
    [158, 52],
    [142, 50],
    [141, 42],
    [135, 35],
    [129, 33],
    [122, 31],
    [120, 25],
    [114, 22],
    [108, 15],
    [104, 8],
    [100, 6],
    [98, 10],
    [94, 17],
    [91, 22],
    [88, 22],
    [80, 13],
    [77, 8],
    [72, 20],
    [66, 25],
    [57, 26],
    [52, 28],
    [55, 24],
    [59, 22],
    [55, 17],
    [45, 12],
    [43, 12],
    [38, 20],
    [35, 28],
    [36, 36],
    [30, 36],
    [27, 37],
    [23, 36],
    [19, 40],
    [12, 44],
    [3, 43],
    [-2, 37],
    [-9, 37],
  ],
  // Australia
  [
    [113, -22],
    [114, -28],
    [115, -34],
    [118, -35],
    [124, -33],
    [130, -32],
    [136, -35],
    [140, -38],
    [145, -38],
    [150, -37],
    [153, -30],
    [153, -25],
    [151, -20],
    [146, -19],
    [142, -11],
    [142, -14],
    [141, -17],
    [136, -15],
    [136, -12],
    [132, -11],
    [126, -14],
    [122, -17],
    [118, -20],
  ],
];

function drawMap(
  canvas: HTMLCanvasElement,
  estimate: Estimate | null,
  gps: { lat: number; lon: number } | null,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w === 0 || h === 0) return;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const styles = getComputedStyle(canvas);
  const ink = styles.getPropertyValue("--tl-ink").trim() || "#0a0a0a";
  const muted = styles.getPropertyValue("--tl-muted").trim() || "#737373";
  const hair = styles.getPropertyValue("--tl-hair").trim() || "#e5e5e5";
  const accent = styles.getPropertyValue("--tl-accent").trim() || "#ff5a2a";

  const ppd = w / 360; // px per degree, both axes
  const oy = Math.max(0, (h - 137 * ppd) / 2); // centre the 82..-55 band
  const x = (lon: number) => (lon + 180) * ppd;
  const y = (lat: number) => oy + (82 - lat) * ppd;

  ctx.clearRect(0, 0, w, h);

  // Land
  ctx.fillStyle = hair;
  ctx.globalAlpha = 0.55;
  for (const poly of LAND) {
    ctx.beginPath();
    poly.forEach(([lon, lat], i) => {
      if (i === 0) ctx.moveTo(x(lon), y(lat));
      else ctx.lineTo(x(lon), y(lat));
    });
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Graticule every 30 degrees
  ctx.strokeStyle = hair;
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 30) {
    ctx.beginPath();
    ctx.moveTo(x(lon), 0);
    ctx.lineTo(x(lon), h);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y(lat));
    ctx.lineTo(w, y(lat));
    ctx.stroke();
  }

  // Distance circles for the tightest (nearest) nodes
  if (estimate) {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35;
    for (const m of estimate.measurements.slice(0, 8)) {
      ctx.beginPath();
      ctx.arc(
        x(m.node.lon),
        y(m.node.lat),
        (m.boundKm / 111) * ppd,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Nodes
  ctx.fillStyle = muted;
  for (const node of LOCATE_NODES) {
    ctx.beginPath();
    ctx.arc(x(node.lon), y(node.lat), 2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (estimate) {
    // Uncertainty radius
    ctx.strokeStyle = accent;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(
      x(estimate.lon),
      y(estimate.lat),
      (estimate.radiusKm / 111) * ppd,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.setLineDash([]);
    // Estimate marker
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(x(estimate.lon), y(estimate.lat), 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    for (const [dx, dy] of [
      [-11, 0],
      [11, 0],
      [0, -11],
      [0, 11],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(x(estimate.lon) + dx * 0.55, y(estimate.lat) + dy * 0.55);
      ctx.lineTo(x(estimate.lon) + dx, y(estimate.lat) + dy);
      ctx.stroke();
    }
  }

  if (gps) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x(gps.lon), y(gps.lat), 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x(gps.lon), y(gps.lat), 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function LocateTool({ locale }: { locale: Locale }) {
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [error, setError] = useState("");
  const [gps, setGps] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsError, setGpsError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const redraw = () => drawMap(canvas, estimate, gps);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [estimate, gps]);

  const run = useCallback(async () => {
    const runId = ++runRef.current;
    setRunning(true);
    setDone(0);
    setEstimate(null);
    setError("");
    const results: Array<{ node: LocateNode; ms: number }> = [];
    let index = 0;
    let finished = 0;
    const worker = async () => {
      while (index < LOCATE_NODES.length) {
        const node = LOCATE_NODES[index++];
        if (!node) break;
        const ms = await measureNode(node);
        if (runRef.current !== runId) return;
        if (ms !== null) results.push({ node, ms });
        finished++;
        setDone(finished);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    if (runRef.current !== runId) return;
    setRunning(false);
    const est = estimateLocation(results);
    if (!est) {
      setError(
        pick(
          locale,
          `只有 ${results.length} 个节点响应，不够定位。换个网络再试。`,
          `Only ${results.length} nodes answered, not enough to locate. Try another network.`,
        ),
      );
      return;
    }
    setEstimate(est);
  }, [locale]);

  const askGps = useCallback(() => {
    setGpsError("");
    if (!navigator.geolocation) {
      setGpsError(
        pick(
          locale,
          "这个浏览器不支持定位。",
          "Geolocation is not supported here.",
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setGps({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () =>
        setGpsError(
          pick(
            locale,
            "没拿到 GPS，可能被拒绝了。",
            "No GPS fix, permission may be denied.",
          ),
        ),
      { timeout: 10000 },
    );
  }, [locale]);

  const gpsKm =
    estimate && gps
      ? haversineKm(estimate.lat, estimate.lon, gps.lat, gps.lon)
      : null;
  const fmt = (v: number) => Math.round(v).toLocaleString();

  return (
    <div>
      <div className="tl-row">
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          onClick={run}
          disabled={running}
        >
          {estimate ? <RotateCcw size={16} /> : <Play size={16} />}
          {running
            ? pick(
                locale,
                `测量中 ${done}/${LOCATE_NODES.length}`,
                `Measuring ${done}/${LOCATE_NODES.length}`,
              )
            : estimate
              ? pick(locale, "重测", "Measure again")
              : pick(locale, "开始定位", "Start")}
        </button>
        <button type="button" className="tl-btn tl-btn-ghost" onClick={askGps}>
          <Crosshair size={16} />
          {pick(locale, "与 GPS 对比", "Compare with GPS")}
        </button>
      </div>

      <canvas ref={canvasRef} className="tl-locate-map" aria-hidden="true" />

      {error && <p className="tl-error">{error}</p>}
      {gpsError && <p className="tl-error">{gpsError}</p>}

      {estimate && (
        <>
          <p className="tl-locate-headline">
            {pick(locale, "大概在", "Roughly near")}{" "}
            <strong>
              {pick(locale, estimate.nearest.zh, estimate.nearest.en)}
            </strong>
            {estimate.nearest.km > 60 &&
              pick(
                locale,
                ` 方向 ${fmt(estimate.nearest.km)} km`,
                `, ${fmt(estimate.nearest.km)} km away`,
              )}
            {pick(
              locale,
              `，半径约 ${fmt(estimate.radiusKm)} km 以内`,
              `, within about ${fmt(estimate.radiusKm)} km`,
            )}
          </p>
          <div className="tl-stat-grid">
            <div className="tl-stat">
              <b>
                {Math.abs(estimate.lat).toFixed(2)}°{" "}
                {estimate.lat >= 0 ? "N" : "S"}
              </b>
              <span>{pick(locale, "估算纬度", "Latitude")}</span>
            </div>
            <div className="tl-stat">
              <b>
                {Math.abs(estimate.lon).toFixed(2)}°{" "}
                {estimate.lon >= 0 ? "E" : "W"}
              </b>
              <span>{pick(locale, "估算经度", "Longitude")}</span>
            </div>
            <div className="tl-stat">
              <b>
                {estimate.measurements.length}/{LOCATE_NODES.length}
              </b>
              <span>{pick(locale, "已响应节点", "Nodes answered")}</span>
            </div>
            <div className="tl-stat">
              <b>{estimate.baselineMs.toFixed(0)} ms</b>
              <span>{pick(locale, "本地延迟基线", "Local baseline")}</span>
            </div>
            {gpsKm !== null && (
              <div className="tl-stat">
                <b>{fmt(gpsKm)} km</b>
                <span>{pick(locale, "与 GPS 相差", "Off from GPS")}</span>
              </div>
            )}
          </div>

          <div className="tl-locate-list">
            {estimate.measurements.map((m) => (
              <div className="tl-locate-row" key={m.node.url}>
                <span className="tl-locate-city">
                  {pick(locale, m.node.zh, m.node.en)}
                </span>
                <span>{m.ms.toFixed(0)} ms</span>
                <span className="tl-locate-bound">≤ {fmt(m.boundKm)} km</span>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="tl-note">
        {pick(
          locale,
          `原理：量到全球 ${LOCATE_NODES.length} 个已知城市云端点的往返延迟。光在光纤里约 20 万公里每秒，1ms 往返最多对应约 100km，所以每个延迟画出一个最大距离圈，叠加求最吻合的点。扣掉的本地基线按最快节点估算。开了代理定位到的是代理出口，不是你本人。全部本地计算，GPS 只在你点按钮时读取、只在本页比距离，不上传。`,
          `How it works: round trips to ${LOCATE_NODES.length} cloud endpoints in known cities. Light in fibre runs about 200,000 km/s, so 1 ms of round trip means at most ~100 km. Each latency draws a maximum-distance circle; the estimate fits all circles at once, after subtracting a local baseline from the fastest node. On a proxy you get located at the exit, not at yourself. Everything is computed locally; GPS is read only when you tap the button and never leaves this page.`,
        )}
      </p>
    </div>
  );
}
