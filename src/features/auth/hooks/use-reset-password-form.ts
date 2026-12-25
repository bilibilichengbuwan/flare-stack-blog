import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "@/lib/toast";
import { getAuthClient } from "@/lib/auth/auth-client";
import { getPasswordAuthErrorMessage } from "@/lib/auth/auth-errors";
import { m } from "@/paraglide/messages";

const createSchema = () =>
  z
    .object({
      newPassword: z.string().min(8, m.reset_validation_min()).max(128),
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: m.reset_validation_mismatch(),
      path: ["confirmPassword"],
    });

type Schema = z.infer<ReturnType<typeof createSchema>>;

export function useResetPasswordForm(options: { token: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const form = useForm<Schema>({
    resolver: standardSchemaResolver(createSchema()),
  });

  const onSubmit = async (data: Schema) => {
    if (!options.token) return;
    setError(null);
    try {
      const { error: resetError } = await getAuthClient().resetPassword({
        newPassword: data.newPassword,
        token: options.token,
      });
      if (resetError) {
        setError(
          getPasswordAuthErrorMessage(resetError) ??
            m.auth_error_default_desc(),
        );
        return;
      }
      toast.success(m.reset_success());
      void navigate({ to: "/login" });
    } catch {
      setError(m.auth_error_default_desc());
    }
  };

  return {
    error,
    register: form.register,
    errors: form.formState.errors,
    isSubmitting: form.formState.isSubmitting,
    handleSubmit: form.handleSubmit(onSubmit),
  };
}
