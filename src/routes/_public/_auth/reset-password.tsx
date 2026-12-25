import { createFileRoute } from "@tanstack/react-router";
import { resetPasswordSearchSchema } from "@/features/auth/auth-search";
import { ResetPasswordPage } from "@/features/auth/components/reset-password-page";
import { useResetPasswordForm } from "@/features/auth/hooks/use-reset-password-form";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/_auth/reset-password")({
  validateSearch: resetPasswordSearchSchema,
  component: RouteComponent,
  head: () => ({
    meta: [
      {
        title: m.reset_title(),
      },
    ],
  }),
});

function RouteComponent() {
  const search = Route.useSearch();
  // The reset callback redirects here with `?token=` for a live link and
  // `?error=INVALID_TOKEN` for a spent or expired one.
  const token = search.error ? null : (search.token ?? null);
  const form = useResetPasswordForm({ token });

  return <ResetPasswordPage token={token} form={form} />;
}
