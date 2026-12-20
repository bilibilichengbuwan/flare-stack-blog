/**
 * Service regions for paid plans, aligned with Waffo Pancake
 * coverage (173 countries as Merchant of Record; the list below is
 * every ISO country/region except mainland China (free-service
 * only), Antarctica, and Waffo's unsupported list:
 * docs.waffo.ai/mor/supported-countries). Names are localized at
 * render time with Intl.DisplayNames.
 */
const PAID_REGION_CODES = [
  "AD AE AG AI AL AM AO AR AS AT AU AW AX AZ BA BB",
  "BD BE BF BG BH BJ BL BM BN BO BQ BR BS BT BV BW",
  "BZ CA CC CG CH CI CK CL CM CO CR CV CW CX CY CZ",
  "DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK",
  "FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ",
  "GR GS GT GU GY HK HM HN HR HU ID IE IL IM IN IO",
  "IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ",
  "LA LC LI LK LR LS LT LU LV MA MC MD ME MF MG MH",
  "MK MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC",
  "NE NF NG NL NO NP NR NU NZ OM PA PE PF PG PH PK",
  "PL PM PN PR PS PT PW PY QA RE RO RS RW SA SB SC",
  "SE SG SH SI SJ SK SL SM SN SR ST SV SX SZ TC TD",
  "TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UG UM",
  "US UY UZ VA VC VE VG VI VN VU WF WS YT ZA ZM",
]
  .join(" ")
  .split(" ");

export const PAID_REGIONS: ReadonlyArray<string> = PAID_REGION_CODES;

const PAID_REGION_SET = new Set(PAID_REGION_CODES);

/**
 * Checkout whitelist: only a known PAID_REGIONS country may buy.
 * Unknown geography (null) and every unsupported/sanctioned code
 * fail closed to the waitlist — never open checkout on a guess.
 */
export function isPaidRegion(country: string | null | undefined): boolean {
  return !!country && PAID_REGION_SET.has(country.toUpperCase());
}

/** Waffo-unsupported countries (alpha-2), for the exclusion note. */
export const EXCLUDED_REGION_CODES = [
  "AF",
  "BI",
  "BY",
  "CF",
  "CD",
  "CU",
  "GW",
  "HT",
  "IR",
  "IQ",
  "LB",
  "LY",
  "ML",
  "MM",
  "NI",
  "KP",
  "RU",
  "SD",
  "SO",
  "SS",
  "SY",
  "YE",
  "ZW",
  "UA",
] as const;

/**
 * Hong Kong, Macao and Taiwan are part of China: display them as
 * 中国香港 / 中国澳门 / 中国台湾 (flags stay the local 🇭🇰 🇲🇴 🇹🇼).
 */
const CHINA_REGION_NAMES: Record<string, { zh: string; en: string }> = {
  HK: { zh: "中国香港", en: "Hong Kong, China" },
  MO: { zh: "中国澳门", en: "Macao, China" },
  TW: { zh: "中国台湾", en: "Taiwan, China" },
};

/** Flag emoji from an ISO alpha-2 code (regional indicators). */
export function regionFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🏳️";
  return String.fromCodePoint(
    0x1f1e6 + code.charCodeAt(0) - 65,
    0x1f1e6 + code.charCodeAt(1) - 65,
  );
}

export function regionName(code: string, locale: string): string {
  const chinaName = CHINA_REGION_NAMES[code];
  if (chinaName) return locale === "en" ? chinaName.en : chinaName.zh;
  try {
    return (
      new Intl.DisplayNames([locale === "en" ? "en" : "zh-CN"], {
        type: "region",
      }).of(code) ?? code
    );
  } catch {
    return code;
  }
}
