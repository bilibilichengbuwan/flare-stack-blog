import { z } from "zod";

const domainRegex = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
const localeSchema = z.enum(["zh", "en"]);
const domainSchema = z
  .string()
  .regex(domainRegex, "Must be a valid domain (e.g., www.example.com)");

const serverEnvSchema = z.object({
  // Signs session cookies and the cookie cache; a short secret is brute-
  // forceable offline from any captured cookie. Docs tell deployers to
  // generate 64 random characters (see docs/deployment.md).
  BETTER_AUTH_SECRET: z.string().min(32),
  // Bootstrap switch: "true" lets the very first User created become Admin.
  // Default off, so a wiped/empty user table cannot hand Admin to whoever
  // signs in first. New deployments set it for the first sign-in, then
  // remove it. Existing deployments with Users are unaffected either way.
  ALLOW_FIRST_USER_ADMIN: z.enum(["true", "false"]).optional(),
  BETTER_AUTH_URL: z.url(),
  LOCALE: localeSchema.catch("zh"),
  GITHUB_CLIENT_ID: z.string(),
  // Google sign-in; both unset = the Google button and linking stay hidden.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string(),
  DOMAIN: domainSchema,
  ENVIRONMENT: z.enum(["dev", "prod", "test"]).optional(),
  UMAMI_WEBSITE_ID: z.string().optional(),
  UMAMI_SRC: z.string().optional(),
  UMAMI_API_URL: z.string().optional(),
  UMAMI_API_KEY: z.string().optional(),
  UMAMI_USERNAME: z.string().optional(),
  UMAMI_PASSWORD: z.string().optional(),
  CAP_SECRET: z.string().optional(),
  // NVIDIA NIM free API key for the /ai page; unset = Workers AI only.
  NVIDIA_API_KEY: z.string().optional(),
  // Google AI Studio (Gemini) free-tier key for /ai; unset = pending.
  GOOGLE_AI_API_KEY: z.string().optional(),
  // Workers AI image generation (/draw) runs on a SEPARATE Cloudflare
  // account (owner's Google-login account) via the REST API, so the
  // blog Worker's own account Neuron allocation stays untouched; no
  // `AI` binding. Both unset = the Klein tiers skip and the image
  // chain falls through to NVIDIA / Google / the anonymous fallback.
  // Token needs the Workers AI permission on that account only.
  CF_AI_ACCOUNT_ID: z.string().optional(),
  CF_AI_API_TOKEN: z.string().optional(),
  AI_STORE_TOKEN: z.string().optional(),
  // Waffo Pancake payments (/pricing). All unset = payment not open,
  // purchase buttons stay "coming soon". Product IDs are one-time
  // products (Go/Plus/Pro annual, USD). A product ID may also live
  // in billing_config (admin-created); env wins when both exist.
  // Environment: "test" or "prod".
  WAFFO_MERCHANT_ID: z.string().optional(),
  WAFFO_PRIVATE_KEY: z.string().optional(),
  WAFFO_PRODUCT_GO: z.string().optional(),
  WAFFO_PRODUCT_PLUS: z.string().optional(),
  WAFFO_PRODUCT_PRO: z.string().optional(),
  WAFFO_ENVIRONMENT: z.string().optional(),
  WAFFO_STORE_ID: z.string().optional(),
  // SSL internal token: encryption root for ACME state and the
  // cert-sync / one-time freessl import channel guard.
  FREESSL_INTERNAL_TOKEN: z.string().optional(),
  // ZeroSSL ACME credentials; unset falls back to the encrypted copy
  // transferred from the retired freessl Worker (ssl_secret).
  ZEROSSL_API_KEY: z.string().optional(),
  ZEROSSL_EAB_KID: z.string().optional(),
  ZEROSSL_EAB_HMAC_KEY: z.string().optional(),
  ACME_CONTACT_EMAIL: z.string().optional(),
  // Tencent EdgeOne intl cert API (CAM sub-user, zone-scoped).
  TENCENT_SECRET_ID: z.string().optional(),
  TENCENT_SECRET_KEY: z.string().optional(),
  EDGEONE_ZONE_ID: z.string().optional(),
  // Checked where it is used: a value that is not https is ignored there.
  UPDATE_SOURCE_URL: z.string().optional(),
  // AdSense publisher ID (pub-xxxxxxxxxxxxxxxx) for /ads.txt; unset = no ads.
  ADSENSE_PUBLISHER_ID: z.string().optional(),
  // TiDB (MySQL) holding every table except posts/comments and their
  // satellites, which stay on D1. All four set = TiDB is live; any unset
  // = everything stays on D1 (tests, rollback). TIDB_HOST may carry a
  // port ("host:4000"); the default is TiDB Cloud's 4000.
  TIDB_HOST: z.string().optional(),
  TIDB_USER: z.string().optional(),
  TIDB_PASSWORD: z.string().optional(),
  TIDB_BLOG_DB: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function serverEnv(env: Env) {
  const result = serverEnvSchema.safeParse(env);

  if (!result.success) {
    console.error(
      JSON.stringify({
        message: "Invalid environment variables",
        error: z.treeifyError(result.error),
      }),
    );
    throw new Error("Invalid environment variables");
  }

  return result.data;
}

export const isNotInProduction = (env: Env) =>
  serverEnv(env).ENVIRONMENT === "test" || serverEnv(env).ENVIRONMENT === "dev";
