import { createFileRoute, useRouteContext } from "@tanstack/react-router";
import { Turnstile, useTurnstile } from "@/components/common/turnstile";
import { ForgotPasswordPage } from "@/features/auth/components/forgot-password-page";
import { useForgotPasswordForm } from "@/features/auth/hooks/use-forgot-password-form";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/_auth/forgot-password")({
  component: RouteComponent,
  head: () => ({
    meta: [
      {
        title: m.forgot_title(),
      },
    ],
  }),
});

function RouteComponent() {
  const { isEmailConfigured } = useRouteContext({ from: "/_public/_auth" });
  const {
    isPending: turnstilePending,
    token: turnstileToken,
    reset: resetTurnstile,
    turnstileProps,
  } = useTurnstile("forgot-password");

  const form = useForgotPasswordForm({ turnstileToken, resetTurnstile });

  return (
    <ForgotPasswordPage
      form={{ ...form, turnstilePending }}
      turnstileElement={
        isEmailConfigured ? (
          <div className="flex justify-center">
            <Turnstile {...turnstileProps} />
          </div>
        ) : null
      }
    />
  );
}
