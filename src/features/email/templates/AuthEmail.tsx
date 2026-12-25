import type { Locale } from "@/lib/i18n";
import { m } from "@/paraglide/messages";
import {
  EmailButton,
  EmailCode,
  EmailHeading,
  EmailLayout,
  EmailNote,
  EmailText,
} from "./EmailLayout";
import type { EmailSite } from "./email-theme";

type AuthEmailProps = {
  locale: Locale;
  site: EmailSite;
} & (
  | { type: "sign-in-code"; code: string }
  | { type: "reset-password"; url: string }
  | { type: "change-email-code"; code: string }
);

export const AuthEmail = (props: AuthEmailProps) => {
  const { locale, site } = props;
  const title =
    props.type === "sign-in-code"
      ? m.email_auth_sign_in_code_subject({}, { locale })
      : props.type === "change-email-code"
        ? m.email_auth_change_email_subject({}, { locale })
        : m.email_auth_reset_password_subject({}, { locale });

  return (
    <EmailLayout locale={locale} previewText={title} site={site}>
      <EmailHeading>{title}</EmailHeading>
      {props.type === "sign-in-code" || props.type === "change-email-code" ? (
        <>
          <EmailText>
            {props.type === "sign-in-code"
              ? m.email_auth_sign_in_code_desc({}, { locale })
              : m.email_auth_change_email_desc({}, { locale })}
          </EmailText>
          <EmailCode>{props.code}</EmailCode>
          <EmailNote>
            {props.type === "sign-in-code"
              ? m.email_auth_sign_in_code_expiry({}, { locale })
              : m.email_auth_change_email_expiry({}, { locale })}
          </EmailNote>
          <EmailNote>
            {props.type === "sign-in-code"
              ? m.email_auth_sign_in_code_ignore({}, { locale })
              : m.email_auth_change_email_ignore({}, { locale })}
          </EmailNote>
        </>
      ) : (
        <>
          <EmailText>
            {m.email_auth_reset_password_desc({}, { locale })}
          </EmailText>
          <EmailButton href={props.url}>
            {m.email_auth_reset_password_button({}, { locale })}
          </EmailButton>
          <EmailNote>
            {m.email_auth_reset_password_expiry({}, { locale })}
          </EmailNote>
          <EmailNote>
            {m.email_auth_reset_password_ignore({}, { locale })}
          </EmailNote>
        </>
      )}
    </EmailLayout>
  );
};
