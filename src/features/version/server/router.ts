import * as UpgradeNoticeService from "@/features/version/service/upgrade-notice.service";
import { UpgradeNoticeResultSchema } from "@/features/version/upgrade-notice.schema";
import { browserAdminProcedure } from "@/lib/orpc/procedure";
import { SuccessResponseSchema } from "@/lib/orpc/success-schema";

// There is no update check: this is the site's own system now, and its
// version is shown in the Admin top bar as a reading, not compared against
// an upstream. What remains is the notice after an upgrade, read from the
// local upgrades file. It is for the Admin who signed in to the site; an
// API Key cannot read it or acknowledge it, and the API document leaves
// both out.

const upgradeNotice = browserAdminProcedure
  .route({
    method: "GET",
    path: "/admin/version/upgrade-notice",
    summary: "Read the notice shown after an upgrade",
    description:
      "The upgrade notes between the version last acknowledged and the running one. On the first read with no record it records the running version and returns no notice.",
    tags: ["Admin Version"],
  })
  .output(UpgradeNoticeResultSchema)
  .handler(({ context }) => UpgradeNoticeService.readUpgradeNotice(context));

const acknowledgeUpgrade = browserAdminProcedure
  .route({
    method: "POST",
    path: "/admin/version/upgrade-notice/acknowledge",
    summary: "Acknowledge the upgrade to the running version",
    tags: ["Admin Version"],
  })
  .output(SuccessResponseSchema)
  .handler(({ context }) =>
    UpgradeNoticeService.acknowledgeUpgradeNotice(context),
  );

export default {
  upgradeNotice,
  acknowledgeUpgrade,
};
