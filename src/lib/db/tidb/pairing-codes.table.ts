import { mysqlTable } from "drizzle-orm/mysql-core";
import { timestampSec, varchar191, longText } from "./columns";
import { user } from "./auth.table";
import { createdAtSec as createdAt } from "./columns";

/**
 * Each Admin's current Pairing Code, one row per Admin: generating a code
 * replaces the row, so an older code stops working. Only the code's hash is
 * stored. Once exchanged, the row records the agent and the API Key it got.
 */
export const PairingCodesTable = mysqlTable("pairing_codes", {
  userId: varchar191("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  codeHash: varchar191("code_hash").notNull().unique(),
  expiresAt: timestampSec("expires_at").notNull(),
  cancelledAt: timestampSec("cancelled_at"),
  pairedAt: timestampSec("paired_at"),
  agentName: longText("agent_name"),
  apiKeyId: varchar191("api_key_id"),
  createdAt,
});
