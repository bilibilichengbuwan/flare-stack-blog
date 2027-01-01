import { createFileRoute, useRouteContext } from "@tanstack/react-router";
import { Captcha, useCaptcha } from "@/components/common/captcha";
import { loginSearchSchema } from "@/features/auth/auth-search";
import { LoginPage } from "@/features/auth/components/login-page";
import { useLoginForm, useSocialLogin } from "@/features/auth/hooks";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/_auth/login")({
  validateSearch: loginSearchSchema,
  component: RouteComponent,
  head: () => ({
    meta: [
      {
        title: m.login_title(),
      },
    ],
  }),
});

function RouteComponent() {
  const { isEmailConfigured } = useRouteContext({ from: "/_public/_auth" });
  const search = Route.useSearch();
  const {
    isPending: captchaPending,
    token: captchaToken,
    slideToken,
    reset: resetCaptcha,
    captchaProps,
  } = useCaptcha("login");

  const resolvedRedirectTo = search.redirectTo;

  const loginForm = useLoginForm({
    captchaToken,
    slideToken,
    resetCaptcha,
    redirectTo: resolvedRedirectTo,
  });

  const socialLogin = useSocialLogin({
    redirectTo: resolvedRedirectTo,
  });

  const captchaElement = isEmailConfigured ? (
    <div className="flex justify-center">
      <Captcha {...captchaProps} />
    </div>
  ) : null;

  const banMessage =
    search.error === "BANNED_USER" && search.error_description
      ? search.error_description
      : null;

  return (
    <LoginPage
      banMessage={banMessage}
      isEmailConfigured={isEmailConfigured}
      loginForm={{
        ...loginForm,
        captchaPending,
      }}
      socialLogin={socialLogin}
      captchaElement={captchaElement}
    />
  );
}
