import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { getAuthClient } from "@/lib/auth/auth-client";
import { getPasswordAuthErrorMessage } from "@/lib/auth/auth-errors";
import { m } from "@/paraglide/messages";

const createSchema = () =>
  z.object({
    email: z.email(m.login_validation_invalid_email()),
  });

type Schema = z.infer<ReturnType<typeof createSchema>>;

export function useForgotPasswordForm(options: {
  captchaToken: string | null;
  slideToken: string | null;
  resetCaptcha: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Schema>({
    resolver: standardSchemaResolver(createSchema()),
  });

  const onSubmit = async (data: Schema) => {
    setError(null);
    try {
      const { error: requestError } =
        await getAuthClient().requestPasswordReset({
          email: data.email,
          redirectTo: "/reset-password",
          fetchOptions: {
            headers: {
              "X-Captcha-Token": options.captchaToken || "",
              ...(options.slideToken
                ? { "X-Slide-Token": options.slideToken }
                : {}),
            },
          },
        });
      if (requestError) {
        setError(
          getPasswordAuthErrorMessage(requestError) ??
            m.auth_error_default_desc(),
        );
        return;
      }
      // The answer is the same whether or not the email is registered;
      // the page says so instead of confirming an account exists.
      setSent(true);
    } catch {
      setError(m.auth_error_default_desc());
    } finally {
      options.resetCaptcha();
    }
  };

  return {
    sent,
    error,
    register: form.register,
    errors: form.formState.errors,
    isSubmitting: form.formState.isSubmitting,
    handleSubmit: form.handleSubmit(onSubmit),
  };
}
