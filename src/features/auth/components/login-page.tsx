import { Check, CircleAlert } from "lucide-react";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { GithubIcon, GoogleIcon } from "@/components/common/brand-icon";
import type { useLoginForm } from "../hooks/use-login-form";
import type { useSocialLogin } from "../hooks/use-social-login";
import { Callout } from "@/components/ui/callout";
import { StatusText } from "@/components/ui/status-text";
import { SIGN_IN_CODE_LENGTH } from "../utils/sign-in-code";
import { m } from "@/paraglide/messages";
import { AuthHeading } from "./auth-elements";
import { PublicNameForm } from "./public-name-form";

interface LoginPageProps {
  /** Set when an OAuth sign-in came back refused for a banned account. */
  banMessage?: string | null;
  isEmailConfigured: boolean;
  loginForm: ReturnType<typeof useLoginForm> & { captchaPending: boolean };
  socialLogin: ReturnType<typeof useSocialLogin>;
  captchaElement: ReactNode;
}

export function LoginPage({
  banMessage,
  isEmailConfigured,
  loginForm,
  socialLogin,
  captchaElement,
}: LoginPageProps) {
  const {
    step,
    method,
    email,
    error,
    signedIn,
    isSubmitting,
    isResending,
    resendSecondsLeft,
    captchaPending,
  } = loginForm;
  const busy = isSubmitting || signedIn || socialLogin.isLoading || isResending;
  const heading =
    step === "code"
      ? {
          title: m.login_code_title(),
          description: m.login_code_desc({ email }),
        }
      : step === "name"
        ? { title: m.login_name_title(), description: m.login_name_desc() }
        : { title: m.login_title(), description: m.login_welcome_back() };

  return (
    <div className="auth-page">
      <AuthHeading title={heading.title} description={heading.description} />
      {banMessage && (
        <Callout tone="danger" icon={CircleAlert} role="alert">
          {banMessage}
        </Callout>
      )}
      {step === "email" && (
        <>
          <Button
            variant={isEmailConfigured ? "regular" : "primary"}
            size="lg"
            onClick={socialLogin.handleGithubLogin}
            disabled={busy}
            loading={socialLogin.loadingProvider === "github"}
            icon={<GithubIcon size={18} />}
            className="auth-action"
          >
            {socialLogin.loadingProvider === "github"
              ? m.login_social_connecting()
              : m.login_github_continue()}
          </Button>
          {socialLogin.googleConfigured && (
            <Button
              variant="regular"
              size="lg"
              onClick={socialLogin.handleGoogleLogin}
              disabled={busy}
              loading={socialLogin.loadingProvider === "google"}
              icon={<GoogleIcon size={18} />}
              className="auth-action"
            >
              {socialLogin.loadingProvider === "google"
                ? m.login_social_connecting()
                : m.login_google_continue()}
            </Button>
          )}
          {socialLogin.errorMessage && (
            <StatusText error>{socialLogin.errorMessage}</StatusText>
          )}
          {isEmailConfigured && (
            <div className="auth-divider">
              <span>{m.login_email_alternative()}</span>
            </div>
          )}
        </>
      )}
      {step === "name" ? (
        <PublicNameForm onSaved={loginForm.finish} />
      ) : (
        isEmailConfigured && (
          <form
            className="auth-form"
            onSubmit={loginForm.handleSubmit}
            noValidate
          >
            {step === "email" && (
              <SegmentedControl
                stretch
                aria-label={m.login_title()}
                value={method}
                onValueChange={loginForm.switchMethod}
                items={[
                  { value: "code", label: m.login_method_code() },
                  { value: "password", label: m.login_method_password() },
                ]}
              />
            )}
            {step === "email" && method === "password" ? (
              <>
                <FormField
                  key="password-email"
                  label={m.login_email_address()}
                  error={loginForm.passwordForm.errors.email?.message}
                  required
                >
                  <Input
                    {...loginForm.passwordForm.register("email")}
                    type="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={m.login_email_placeholder()}
                    disabled={busy}
                  />
                </FormField>
                <FormField
                  key="password"
                  label={m.login_password_label()}
                  error={loginForm.passwordForm.errors.password?.message}
                  required
                >
                  <PasswordInput
                    {...loginForm.passwordForm.register("password")}
                    autoComplete="current-password"
                    placeholder={m.login_password_placeholder()}
                    disabled={busy}
                  />
                </FormField>
              </>
            ) : step === "email" ? (
              <FormField
                key="email"
                label={m.login_email_address()}
                error={loginForm.emailForm.errors.email?.message}
                required
              >
                <Input
                  {...loginForm.emailForm.register("email")}
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={m.login_email_placeholder()}
                  disabled={busy}
                />
              </FormField>
            ) : (
              <FormField
                key="code"
                label={m.login_code_label()}
                error={loginForm.codeForm.errors.code?.message}
                required
              >
                <Input
                  {...loginForm.codeForm.register("code")}
                  className="auth-code-input"
                  inputMode="numeric"
                  autoFocus
                  autoComplete="one-time-code"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={"0".repeat(SIGN_IN_CODE_LENGTH)}
                  disabled={busy}
                />
              </FormField>
            )}
            {error && (
              <Callout tone="danger" icon={CircleAlert} role="alert">
                {error}
              </Callout>
            )}
            {step === "email" && (
              <div className="auth-verification">{captchaElement}</div>
            )}
            {step === "email" ? (
              <>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="auth-action"
                  disabled={busy || captchaPending}
                  loading={isSubmitting}
                >
                  {method === "password"
                    ? isSubmitting
                      ? m.login_submitting()
                      : m.login_code_submit()
                    : isSubmitting
                      ? m.login_code_sending()
                      : m.login_email_submit()}
                </Button>
                {method === "password" && (
                  <>
                    <div className="auth-code-actions">
                      <a href="/forgot-password">{m.login_forgot_password()}</a>
                    </div>
                    <p className="auth-agree">{m.login_password_hint()}</p>
                  </>
                )}
              </>
            ) : (
              <>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="auth-action"
                  disabled={busy}
                  loading={isSubmitting}
                  icon={signedIn ? <Check size={16} /> : null}
                >
                  {isSubmitting
                    ? m.login_submitting()
                    : signedIn
                      ? m.login_toast_success()
                      : m.login_code_submit()}
                </Button>
                <div className="auth-code-actions">
                  <Button
                    variant="text"
                    onClick={loginForm.resend}
                    disabled={busy || captchaPending || resendSecondsLeft > 0}
                    loading={isResending}
                  >
                    {resendSecondsLeft > 0
                      ? m.login_code_resend_in({
                          seconds: String(resendSecondsLeft),
                        })
                      : m.login_code_resend()}
                  </Button>
                  <Button
                    variant="text"
                    onClick={loginForm.changeEmail}
                    disabled={busy}
                  >
                    {m.login_code_change_email()}
                  </Button>
                </div>
              </>
            )}
          </form>
        )
      )}
      <p className="auth-agree">
        {m.login_agree_prefix()} <a href="/terms">{m.footer_terms()}</a>{" "}
        {m.login_agree_and()} <a href="/privacy">{m.footer_privacy()}</a>
      </p>
    </div>
  );
}
