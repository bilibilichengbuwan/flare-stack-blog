import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsPage } from "@/features/announcements/components/announcement-bar";

export const Route = createFileRoute("/_public/announcements")({
  loader: () => ({ title: "公告 · chengbuwan blog" }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: AnnouncementsPage,
});
