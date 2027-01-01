import { mysqlTable, check } from "drizzle-orm/mysql-core";
import { bigintCol, jsonText } from "./columns";
import { sql } from "drizzle-orm";
import type { StoredSystemConfig } from "@/features/config/config.storage";
import { updatedAtSec as updatedAt } from "./columns";

export const SystemConfigTable = mysqlTable(
  "system_config",
  {
    id: bigintCol("id").primaryKey().notNull().default(1),
    configJson: jsonText<StoredSystemConfig>("config_json").notNull(),
    siteRevision: bigintCol("site_revision").notNull().default(0),
    notificationRevision: bigintCol("notification_revision")
      .notNull()
      .default(0),
    updatedAt,
  },
  (table) => [
    check("system_config_singleton", sql`${table.id} = 1`),
    check("system_config_valid_json", sql`JSON_VALID(${table.configJson})`),
    check(
      "system_config_revisions",
      sql`${table.siteRevision} >= 0 AND ${table.notificationRevision} >= 0`,
    ),
  ],
);
