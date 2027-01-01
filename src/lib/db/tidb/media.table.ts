import { mysqlTable, index } from "drizzle-orm/mysql-core";
import { bigintCol, varchar191, longText } from "./columns";
import { createdAtSec as createdAt, autoincrementId as id } from "./columns";

export const MediaTable = mysqlTable(
  "media",
  {
    id,
    key: varchar191("key").notNull().unique(),
    url: longText("url").notNull(),
    fileName: longText("file_name").notNull(),
    width: bigintCol("width"),
    height: bigintCol("height"),
    mimeType: longText("mime_type").notNull(),
    sizeInBytes: bigintCol("size_in_bytes").notNull(),
    createdAt,
  },
  (table) => [index("created_at_idx_media").on(table.createdAt)],
);
