import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { m } from "@/paraglide/messages";
import type { useForgotPasswordForm } from "../hooks/use-forgot-password-form";
import { AuthHeading } from "./auth-elements";

interface ForgotPasswordPageProps {
  form: ReturnType<typeof useForgotPasswordForm> & {
    turnstilePending: boolean;
  };
  turnstileElement: ReactNode;
}

export function ForgotPasswordPage({
  form,
  turnstileElement,
}: ForgotPasswordPageProps) {
  if (form.sent) {
    return (
      <div className="auth-page">
        <AuthHeading
          title={m.forgot_sent_title()}
          description={m.forgot_sent_desc()}
        />
        <p className="auth-agree">
          <a href="/login">{m.forgot_back_login()}</a>
        </p>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <AuthHeading title={m.forgot_title()} description={m.forgot_desc()} />
      <form className="auth-form" onSubmit={form.handleSubmit} noValidate>
        <FormField
          label={m.login_email_address()}
          error={form.errors.email?.message}
          required
        >
          <Input
            {...form.register("email")}
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={m.login_email_placeholder()}
            disabled={form.isSubmitting}
          />
        </FormField>
        {form.error && (
          <Callout tone="danger" icon={CircleAlert} role="alert">
            {form.error}
          </Callout>
        )}
        <div className="auth-verification">{turnstileElement}</div>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="auth-action"
          disabled={form.isSubmitting || form.turnstilePending}
          loading={form.isSubmitting}
        >
          {form.isSubmitting ? m.forgot_sending() : m.forgot_submit()}
        </Button>
      </form>
      <p className="auth-agree">
        <a href="/login">{m.forgot_back_login()}</a>
      </p>
    </div>
  );
}
