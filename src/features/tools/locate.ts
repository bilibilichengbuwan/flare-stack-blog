/**
 * Latency triangulation for /tools/latency-locate.
 *
 * The browser times HTTPS round trips to cloud endpoints whose region
 * (and therefore city) is fixed and known. Light in fibre covers
 * roughly 200,000 km/s, so a round trip of 1 ms cannot come from
 * farther than about 100 km. Each node gives a maximum-distance
 * circle; the estimate is the point that best fits all circles,
 * assuming real routes run longer than the straight line (fitted
 * distance is modelled at 72% of each circle's radius).
 *
 * Everything runs locally. A proxy user gets located at the proxy
 * exit, which is the point of the demo.
 */

export interface LocateNode {
  /** City label, zh / en. */
  zh: string;
  en: string;
  lat: number;
  lon: number;
  /** Region-fixed HTTPS endpoint timed with a no-cors fetch. */
  url: string;
}

const n = (
  zh: string,
  en: string,
  lat: number,
  lon: number,
  host: string,
): LocateNode => ({ zh, en, lat, lon, url: `https://${host}/` });

/**
 * Region-pinned endpoints only (AWS S3 / Alibaba OSS / Tencent COS /
 * Oracle Object Storage / Google AI Platform / Vultr ping hosts).
 * Anycast CDNs are useless here: they answer from the nearest edge.
 * Reachability verified 2026-12-27; dead nodes are skipped at runtime.
 */
export const LOCATE_NODES: Array<LocateNode> = [
  n("杭州", "Hangzhou", 30.27, 120.15, "oss-cn-hangzhou.aliyuncs.com"),
  n("上海", "Shanghai", 31.23, 121.47, "cos.ap-shanghai.myqcloud.com"),
  n("北京", "Beijing", 39.9, 116.4, "oss-cn-beijing.aliyuncs.com"),
  n("深圳", "Shenzhen", 22.55, 114.06, "oss-cn-shenzhen.aliyuncs.com"),
  n("广州", "Guangzhou", 23.13, 113.26, "cos.ap-guangzhou.myqcloud.com"),
  n("成都", "Chengdu", 30.57, 104.07, "oss-cn-chengdu.aliyuncs.com"),
  n("香港", "Hong Kong", 22.32, 114.17, "s3.ap-east-1.amazonaws.com"),
  n("东京", "Tokyo", 35.68, 139.69, "s3.ap-northeast-1.amazonaws.com"),
  n("大阪", "Osaka", 34.69, 135.5, "s3.ap-northeast-3.amazonaws.com"),
  n("首尔", "Seoul", 37.57, 126.98, "s3.ap-northeast-2.amazonaws.com"),
  n("新加坡", "Singapore", 1.35, 103.82, "s3.ap-southeast-1.amazonaws.com"),
  n("吉隆坡", "Kuala Lumpur", 3.14, 101.69, "oss-ap-southeast-3.aliyuncs.com"),
  n("雅加达", "Jakarta", -6.21, 106.85, "s3.ap-southeast-3.amazonaws.com"),
  n("孟买", "Mumbai", 19.08, 72.88, "s3.ap-south-1.amazonaws.com"),
  n("海得拉巴", "Hyderabad", 17.39, 78.49, "s3.ap-south-2.amazonaws.com"),
  n("悉尼", "Sydney", -33.87, 151.21, "s3.ap-southeast-2.amazonaws.com"),
  n("墨尔本", "Melbourne", -37.81, 145.0, "s3.ap-southeast-4.amazonaws.com"),
  n("迪拜", "Dubai", 25.2, 55.27, "s3.me-central-1.amazonaws.com"),
  n(
    "吉达",
    "Jeddah",
    21.49,
    39.19,
    "objectstorage.me-jeddah-1.oraclecloud.com",
  ),
  n("特拉维夫", "Tel Aviv", 32.09, 34.78, "s3.il-central-1.amazonaws.com"),
  n("伦敦", "London", 51.51, -0.13, "s3.eu-west-2.amazonaws.com"),
  n("巴黎", "Paris", 48.86, 2.35, "s3.eu-west-3.amazonaws.com"),
  n("都柏林", "Dublin", 53.35, -6.26, "s3.eu-west-1.amazonaws.com"),
  n("法兰克福", "Frankfurt", 50.11, 8.68, "s3.eu-central-1.amazonaws.com"),
  n("苏黎世", "Zurich", 47.38, 8.54, "s3.eu-central-2.amazonaws.com"),
  n("米兰", "Milan", 45.46, 9.19, "s3.eu-south-1.amazonaws.com"),
  n("西班牙", "Spain", 41.65, -0.89, "s3.eu-south-2.amazonaws.com"),
  n("斯德哥尔摩", "Stockholm", 59.33, 18.07, "s3.eu-north-1.amazonaws.com"),
  n(
    "荷兰",
    "Netherlands",
    53.44,
    6.83,
    "europe-west4-aiplatform.googleapis.com",
  ),
  n("鲁贝", "Roubaix", 50.69, 3.17, "proof.ovh.net"),
  n("开普敦", "Cape Town", -33.92, 18.42, "s3.af-south-1.amazonaws.com"),
  n(
    "约翰内斯堡",
    "Johannesburg",
    -26.2,
    28.05,
    "objectstorage.af-johannesburg-1.oraclecloud.com",
  ),
  n("弗吉尼亚", "Virginia", 39.04, -77.49, "s3.us-east-1.amazonaws.com"),
  n("俄亥俄", "Ohio", 39.96, -83.0, "s3.us-east-2.amazonaws.com"),
  n("旧金山", "San Francisco", 37.77, -122.42, "s3.us-west-1.amazonaws.com"),
  n("俄勒冈", "Oregon", 45.87, -119.7, "s3.us-west-2.amazonaws.com"),
  n("洛杉矶", "Los Angeles", 34.05, -118.24, "lax-ca-us-ping.vultr.com"),
  n(
    "凤凰城",
    "Phoenix",
    33.45,
    -112.07,
    "objectstorage.us-phoenix-1.oraclecloud.com",
  ),
  n("爱荷华", "Iowa", 41.26, -95.86, "us-central1-aiplatform.googleapis.com"),
  n("蒙特利尔", "Montreal", 45.5, -73.57, "s3.ca-central-1.amazonaws.com"),
  n(
    "多伦多",
    "Toronto",
    43.65,
    -79.38,
    "objectstorage.ca-toronto-1.oraclecloud.com",
  ),
  n("卡尔加里", "Calgary", 51.04, -114.07, "s3.ca-west-1.amazonaws.com"),
  n("墨西哥城", "Mexico City", 19.43, -99.13, "s3.mx-central-1.amazonaws.com"),
  n("圣保罗", "São Paulo", -23.55, -46.63, "s3.sa-east-1.amazonaws.com"),
  n(
    "圣地亚哥",
    "Santiago",
    -33.45,
    -70.67,
    "objectstorage.sa-santiago-1.oraclecloud.com",
  ),
];

/** Major cities for naming the estimate; node cities included. */
export const LOCATE_CITIES: Array<{
  zh: string;
  en: string;
  lat: number;
  lon: number;
}> = [
  ...LOCATE_NODES.map(({ zh, en, lat, lon }) => ({ zh, en, lat, lon })),
  { zh: "福州", en: "Fuzhou", lat: 26.08, lon: 119.28 },
  { zh: "台北", en: "Taipei", lat: 25.03, lon: 121.57 },
  { zh: "曼谷", en: "Bangkok", lat: 13.76, lon: 100.5 },
  { zh: "河内", en: "Hanoi", lat: 21.03, lon: 105.85 },
  { zh: "马尼拉", en: "Manila", lat: 14.6, lon: 120.98 },
  { zh: "新德里", en: "New Delhi", lat: 28.61, lon: 77.21 },
  { zh: "卡拉奇", en: "Karachi", lat: 24.86, lon: 67.0 },
  { zh: "莫斯科", en: "Moscow", lat: 55.76, lon: 37.62 },
  { zh: "伊斯坦布尔", en: "Istanbul", lat: 41.01, lon: 28.98 },
  { zh: "开罗", en: "Cairo", lat: 30.04, lon: 31.24 },
  { zh: "拉各斯", en: "Lagos", lat: 6.52, lon: 3.37 },
  { zh: "内罗毕", en: "Nairobi", lat: -1.29, lon: 36.82 },
  { zh: "纽约", en: "New York", lat: 40.71, lon: -74.01 },
  { zh: "芝加哥", en: "Chicago", lat: 41.88, lon: -87.63 },
  { zh: "达拉斯", en: "Dallas", lat: 32.78, lon: -96.8 },
  { zh: "西雅图", en: "Seattle", lat: 47.61, lon: -122.33 },
  { zh: "温哥华", en: "Vancouver", lat: 49.28, lon: -123.12 },
  { zh: "安克雷奇", en: "Anchorage", lat: 61.22, lon: -149.9 },
  { zh: "朱诺", en: "Juneau", lat: 58.3, lon: -134.42 },
  { zh: "檀香山", en: "Honolulu", lat: 21.31, lon: -157.86 },
  { zh: "利马", en: "Lima", lat: -12.05, lon: -77.04 },
  { zh: "布宜诺斯艾利斯", en: "Buenos Aires", lat: -34.6, lon: -58.38 },
  { zh: "奥克兰", en: "Auckland", lat: -36.85, lon: 174.76 },
  { zh: "柏林", en: "Berlin", lat: 52.52, lon: 13.4 },
  { zh: "华沙", en: "Warsaw", lat: 52.23, lon: 21.01 },
  { zh: "雷克雅未克", en: "Reykjavik", lat: 64.15, lon: -21.94 },
];

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface Measurement {
  node: LocateNode;
  /** Best (minimum) round trip in milliseconds. */
  ms: number;
  /** Maximum distance implied by the speed of light, km. */
  boundKm: number;
}

export interface Estimate {
  lat: number;
  lon: number;
  /** Rough uncertainty radius, km. */
  radiusKm: number;
  /** Local baseline subtracted from every measurement, ms. */
  baselineMs: number;
  nearest: { zh: string; en: string; km: number };
  measurements: Array<Measurement>;
}

/**
 * Local baseline: last-mile + server processing time that is not
 * distance. Estimated from the fastest node, capped so a far-away
 * user does not subtract real distance.
 */
export function baselineFor(minMs: number): number {
  return Math.min(20, Math.max(2, minMs * 0.6));
}

export function boundKmFor(ms: number, baselineMs: number): number {
  return Math.max(50, (ms - baselineMs) * 100);
}

/** Routes bend; fitted distance is modelled at this share of the bound. */
const ROUTE_FACTOR = 0.72;

function scoreAt(lat: number, lon: number, ms: Array<Measurement>): number {
  let score = 0;
  for (const m of ms) {
    const d = haversineKm(lat, lon, m.node.lat, m.node.lon);
    const target = ROUTE_FACTOR * m.boundKm;
    const scale = 0.45 * m.boundKm + 250;
    const weight = 1000 / (m.boundKm + 1000);
    score += weight * ((d - target) / scale) ** 2;
  }
  return score;
}

export function estimateLocation(
  raw: Array<{ node: LocateNode; ms: number }>,
): Estimate | null {
  const usable = raw.filter((r) => Number.isFinite(r.ms) && r.ms > 0);
  if (usable.length < 4) return null;
  const baselineMs = baselineFor(Math.min(...usable.map((r) => r.ms)));
  const measurements: Array<Measurement> = usable
    .map((r) => ({ ...r, boundKm: boundKmFor(r.ms, baselineMs) }))
    .sort((a, b) => a.ms - b.ms);

  // Coarse grid over the inhabited band, then refine around the best.
  let best = { lat: 0, lon: 0, score: Number.POSITIVE_INFINITY };
  const grid: Array<{ lat: number; lon: number; score: number }> = [];
  for (let lat = -56; lat <= 76; lat += 2) {
    for (let lon = -180; lon < 180; lon += 2) {
      const score = scoreAt(lat, lon, measurements);
      grid.push({ lat, lon, score });
      if (score < best.score) best = { lat, lon, score };
    }
  }
  for (let step = 0.5; step >= 0.125; step /= 2) {
    for (let dLat = -2; dLat <= 2; dLat++) {
      for (let dLon = -2; dLon <= 2; dLon++) {
        const lat = best.lat + dLat * step;
        const lon = best.lon + dLon * step;
        const score = scoreAt(lat, lon, measurements);
        if (score < best.score) best = { lat, lon, score };
      }
    }
  }

  // Uncertainty: how far the near-best region spreads from the estimate.
  const threshold = best.score * 1.25 + 0.05;
  const spread = grid
    .filter((g) => g.score <= threshold)
    .map((g) => haversineKm(best.lat, best.lon, g.lat, g.lon))
    .sort((a, b) => a - b);
  const radiusKm =
    spread.length > 0
      ? Math.min(
          3000,
          Math.max(120, spread[Math.floor(spread.length * 0.9)] ?? 120),
        )
      : 1000;

  let nearest = { zh: "", en: "", km: Number.POSITIVE_INFINITY };
  for (const city of LOCATE_CITIES) {
    const km = haversineKm(best.lat, best.lon, city.lat, city.lon);
    if (km < nearest.km) nearest = { zh: city.zh, en: city.en, km };
  }

  return {
    lat: best.lat,
    lon: best.lon,
    radiusKm,
    baselineMs,
    nearest,
    measurements,
  };
}
