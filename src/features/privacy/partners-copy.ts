import type { PrivacyCopy } from "./privacy-copy";

/**
 * The partners page: way and 极云方程式, each with its own formal terms.
 * Both arrangements run for half a year (2027-01-02 to 2027-07-02);
 * renewal is decided when the term ends. Neither partner represents
 * 欲海星辰, 欲蓝云 or chengbuwan blog, and neither handles business
 * on their behalf.
 */

const ZH: PrivacyCopy = {
  title: "合作伙伴",
  intro:
    "本页列明 chengbuwan blog 当前的合作伙伴及其合作条款。合作有效期为半年，自 2027 年 1 月 2 日起至 2027 年 7 月 2 日止；到期是否续约，视合作情况另行决定。合作伙伴不代表欲海星辰、欲蓝云或 chengbuwan blog，也不代办其任何业务。",
  sections: [
    {
      heading: "way 合作条款",
      paragraphs: [
        "第一条 way 为免费托管合作用户，其站点由 way 独立运营。",
        "第二条 站点内容、合规与售后由 way 自行负责，与 chengbuwan blog 无关。",
        "第三条 way 须遵守免费托管规则；违反规则的站点可被冻结或下架。",
        "第四条 way 不代表欲海星辰、欲蓝云或 chengbuwan blog，也不代办其任何业务；way 的观点与行为不代表上述各方立场。",
        "第五条 本条款有效期为 2027 年 1 月 2 日至 2027 年 7 月 2 日，到期是否续约视情况决定。",
      ],
    },
    {
      heading: "极云方程式合作条款",
      paragraphs: [
        "第一条 chengbuwan blog 与极云方程式仅做友商互推与流量引流，并在 QQ 群内提供部分咨询；除此之外不涉及其他经营合作。",
        "第二条 QQ 群咨询仅为一般性答疑，不构成服务承诺；双方各自独立运营，各自负责自身服务、售后与合规。",
        "第三条 chengbuwan blog 不参与极云方程式的经营，不承担其经营责任。",
        "第四条 本合作不具排他性，任一方可随时终止合作。",
        "第五条 极云方程式不代表欲海星辰、欲蓝云或 chengbuwan blog，也不代办其任何业务；极云方程式的观点与行为不代表上述各方立场。",
        "第六条 本条款有效期为 2027 年 1 月 2 日至 2027 年 7 月 2 日，到期是否续约视情况决定。",
      ],
    },
  ],
  updated: "生效日期：2027 年 1 月 2 日 · 有效期至 2027 年 7 月 2 日",
};

const EN: PrivacyCopy = {
  title: "Partners",
  intro:
    "This page lists the current partners of chengbuwan blog and the terms of each arrangement. Both arrangements run for half a year, from January 2, 2027 to July 2, 2027; whether they are renewed will be decided when the term ends. No partner represents 欲海星辰 (Yusea Seeker), 欲蓝云 (Yulan Cloud) or chengbuwan blog, and no partner handles business on their behalf.",
  sections: [
    {
      heading: "way — Partnership Terms",
      paragraphs: [
        "Article 1. way is a free-hosting partner user; its site is operated independently by way.",
        "Article 2. Site content, compliance and after-sales support are way's own responsibility and are unrelated to chengbuwan blog.",
        "Article 3. way must follow the free-hosting rules; sites that break the rules may be frozen or taken down.",
        "Article 4. way does not represent 欲海星辰, 欲蓝云 or chengbuwan blog, and does not handle any business on their behalf; way's views and actions do not represent any of them.",
        "Article 5. These terms are valid from January 2, 2027 to July 2, 2027; renewal will be decided based on how the arrangement goes.",
      ],
    },
    {
      heading: "极云方程式 (Jiyun Fangchengshi) — Partnership Terms",
      paragraphs: [
        "Article 1. chengbuwan blog and 极云方程式 only cross-promote each other as friendly services, refer traffic, and provide limited consultation in the QQ group; no other business cooperation is involved.",
        "Article 2. QQ group consultation is general Q&A only and is not a service commitment; each side operates independently and is responsible for its own services, after-sales support and compliance.",
        "Article 3. chengbuwan blog does not take part in the operation of 极云方程式 and bears no responsibility for its business.",
        "Article 4. This arrangement is non-exclusive, and either side may end it at any time.",
        "Article 5. 极云方程式 does not represent 欲海星辰, 欲蓝云 or chengbuwan blog, and does not handle any business on their behalf; its views and actions do not represent any of them.",
        "Article 6. These terms are valid from January 2, 2027 to July 2, 2027; renewal will be decided based on how the arrangement goes.",
      ],
    },
  ],
  updated: "Effective January 2, 2027 · Valid until July 2, 2027",
};

/** The partners page in the reader's language; anything but English reads Chinese. */
export function partnersCopy(locale: string): PrivacyCopy {
  return locale === "en" ? EN : ZH;
}
