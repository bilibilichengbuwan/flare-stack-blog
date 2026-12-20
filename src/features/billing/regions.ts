/**
 * Service regions for paid plans.
 *
 * Paid subscriptions are offered in 200+ countries and regions.
 * Mainland China is free-service only (see the special-region note on
 * /pricing); comprehensively sanctioned regions (North Korea, Iran,
 * Cuba, Syria, plus Crimea and the Donetsk/Luhansk regions) and
 * Antarctica are not served. Names are localized at render time with
 * Intl.DisplayNames, so only ISO 3166-1 alpha-2 codes live here.
 */
const PAID_REGION_CODES = [
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA",
  "BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT",
  "BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CO CR",
  "CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER",
  "ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI",
  "GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT",
  "HU ID IE IL IM IN IO IQ IS IT JE JM JO JP KE KG",
  "KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT",
  "LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP",
  "MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI",
  "NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN",
  "PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE",
  "SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TC",
  "TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA",
  "UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT",
  "ZA ZM ZW",
]
  .join(" ")
  .split(" ");

export const PAID_REGIONS: ReadonlyArray<string> = PAID_REGION_CODES;

/** Regions paid plans are not sold in, for the exclusion note. */
export const EXCLUDED_REGION_CODES = ["KP", "IR", "CU", "SY"] as const;

export function regionName(code: string, locale: string): string {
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
