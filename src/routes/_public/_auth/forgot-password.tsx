import { createFileRoute, useRouteContext } from "@tanstack/react-router";
import { Captcha, useCaptcha } from "@/components/common/captcha";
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
    isPending: captchaPending,
    token: captchaToken,
    slideToken,
    reset: resetCaptcha,
    captchaProps,
  } = useCaptcha("forgot-password");

  const form = useForgotPasswordForm({
    captchaToken,
    slideToken,
    resetCaptcha,
  });

  return (
    <ForgotPasswordPage
      form={{ ...form, captchaPending }}
      captchaElement={
        isEmailConfigured ? (
          <div className="flex justify-center">
            <Captcha {...captchaProps} />
          </div>
        ) : null
      }
    />
  );
}
