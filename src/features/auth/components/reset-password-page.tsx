import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { m } from "@/paraglide/messages";
import type { useResetPasswordForm } from "../hooks/use-reset-password-form";
import { AuthHeading } from "./auth-elements";

interface ResetPasswordPageProps {
  /** Null when the link carried no usable token. */
  token: string | null;
  form: ReturnType<typeof useResetPasswordForm>;
}

export function ResetPasswordPage({ token, form }: ResetPasswordPageProps) {
  if (!token) {
    return (
      <div className="auth-page">
        <AuthHeading
          title={m.reset_title()}
          description={m.auth_error_reset_token_invalid()}
        />
        <p className="auth-agree">
          <a href="/forgot-password">{m.forgot_title()}</a>
          {" · "}
          <a href="/login">{m.forgot_back_login()}</a>
        </p>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <AuthHeading title={m.reset_title()} description={m.reset_desc()} />
      <form className="auth-form" onSubmit={form.handleSubmit} noValidate>
        <FormField
          label={m.reset_new_password()}
          hint={m.profile_password_hint()}
          error={form.errors.newPassword?.message}
          required
        >
          <PasswordInput
            {...form.register("newPassword")}
            autoComplete="new-password"
            disabled={form.isSubmitting}
          />
        </FormField>
        <FormField
          label={m.reset_confirm_password()}
          error={form.errors.confirmPassword?.message}
          required
        >
          <PasswordInput
            {...form.register("confirmPassword")}
            autoComplete="new-password"
            disabled={form.isSubmitting}
          />
        </FormField>
        {form.error && (
          <Callout tone="danger" icon={CircleAlert} role="alert">
            {form.error}
          </Callout>
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="auth-action"
          disabled={form.isSubmitting}
          loading={form.isSubmitting}
        >
          {form.isSubmitting ? m.reset_submitting() : m.reset_submit()}
        </Button>
      </form>
    </div>
  );
}
