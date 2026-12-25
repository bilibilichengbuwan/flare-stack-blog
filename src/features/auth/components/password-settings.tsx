import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { m } from "@/paraglide/messages";
import { usePasswordSettings } from "../hooks/use-password-settings";

/** Set the first password, or change it with the current one. */
export function PasswordSettings() {
  const settings = usePasswordSettings();

  return (
    <section className="account-setting">
      <div className="account-setting-row">
        <div>
          <h2>{m.profile_password_title()}</h2>
          <p>
            {settings.isLoading
              ? m.profile_password_loading()
              : settings.isError
                ? m.profile_password_failed()
                : settings.hasPassword
                  ? m.profile_password_desc_set()
                  : m.profile_password_desc_none()}
          </p>
        </div>
        {settings.isError && (
          <Button variant="text" onClick={settings.reload}>
            {m.account_retry()}
          </Button>
        )}
      </div>
      {!settings.isLoading && !settings.isError && (
        <form
          className="account-password-form"
          onSubmit={settings.handleSubmit}
          noValidate
        >
          {settings.hasPassword && (
            <FormField
              label={m.profile_password_current()}
              error={settings.errors.currentPassword?.message}
              required
            >
              <PasswordInput
                {...settings.register("currentPassword")}
                autoComplete="current-password"
                disabled={settings.isSubmitting}
              />
            </FormField>
          )}
          <FormField
            label={m.profile_password_new()}
            hint={m.profile_password_hint()}
            error={settings.errors.newPassword?.message}
            required
          >
            <PasswordInput
              {...settings.register("newPassword")}
              autoComplete="new-password"
              disabled={settings.isSubmitting}
            />
          </FormField>
          <FormField
            label={m.profile_password_confirm()}
            error={settings.errors.confirmPassword?.message}
            required
          >
            <PasswordInput
              {...settings.register("confirmPassword")}
              autoComplete="new-password"
              disabled={settings.isSubmitting}
            />
          </FormField>
          <div className="account-save">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={settings.isSubmitting}
              disabled={settings.isSubmitting}
            >
              {settings.hasPassword
                ? m.profile_password_change_submit()
                : m.profile_password_set_submit()}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
