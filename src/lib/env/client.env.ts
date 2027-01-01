import { z } from "zod/mini";

const clientEnvSchema = z.object({
  VITE_UMAMI_WEBSITE_ID: z.optional(z.string()),
});

export function clientEnv() {
  return clientEnvSchema.parse(import.meta.env);
}
