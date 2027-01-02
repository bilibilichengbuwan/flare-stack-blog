import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsAdminPage } from "@/features/announcements/components/announcements-admin-page";

export const Route = createFileRoute("/admin/announcements")({
  ssr: false,
  loader: () => ({ title: "公告" }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: AnnouncementsAdminPage,
});
