import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { mediaSearchSchema } from "@/features/media/media-search";
import { MediaLibrary } from "@/features/media/components/media-library";
import { m } from "@/paraglide/messages";

const MediaLibraryPageSkeleton = lazy(() =>
  import(
    "@/features/media/components/media-library/media-library-skeleton"
  ).then((mod) => ({ default: mod.MediaLibraryPageSkeleton })),
);

function PendingMediaLibrary() {
  return (
    <Suspense fallback={null}>
      <MediaLibraryPageSkeleton />
    </Suspense>
  );
}

export const Route = createFileRoute("/admin/media/")({
  ssr: false,
  validateSearch: mediaSearchSchema,
  component: MediaLibrary,
  pendingComponent: PendingMediaLibrary,
  pendingMs: 0,
  loader: () => ({
    title: m.media_title(),
  }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.title,
      },
    ],
  }),
});
