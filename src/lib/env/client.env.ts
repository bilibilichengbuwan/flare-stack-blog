import { z } from "zod/mini";

const clientEnvSchema = z.object({
  VITE_UMAMI_WEBSITE_ID: z.optional(z.string()),
  VITE_TURNSTILE_SITE_KEY: z.optional(z.string()),
  VITE_ADSENSE_CLIENT_ID: z.optional(z.string()),
  VITE_ADSENSE_SLOT_POST: z.optional(z.string()),
  VITE_ADSENSE_SLOT_FOOTER: z.optional(z.string()),
});

export function clientEnv() {
  return clientEnvSchema.parse(import.meta.env);
}
