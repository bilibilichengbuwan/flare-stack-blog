import { createFileRoute } from "@tanstack/react-router";
import { AiUsersPage } from "@/features/ai-users/components/ai-users-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/ai-users")({
  ssr: false,
  loader: () => ({ title: m.admin_sidebar_ai_users() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: AiUsersPage,
});
