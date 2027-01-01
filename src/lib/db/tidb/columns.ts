import { bigint, customType, longtext, varchar } from "drizzle-orm/mysql-core";

/**
 * MySQL/TiDB mirrors of the SQLite column modes the D1 schema uses, so a
 * migrated table reads and writes the same JS values (Date, boolean, parsed
 * JSON) and stores the same numbers the D1 rows held: the data copy is a
 * plain row copy, no value conversion. Timestamps stay integer columns
 * (milliseconds or seconds since the epoch, as each table already had),
 * booleans stay 0/1, JSON stays JSON text.
 *
 * The same column objects also run against D1 while TiDB is unconfigured
 * (the fallback in `src/lib/db/index.ts`): Drizzle renders them with the
 * SQLite dialect then, and the driver conversions below match SQLite's
 * storage too, so no SQL default may appear here — defaults are JS-side
 * (`$defaultFn`), which both dialects apply before the statement is built.
 */

export const timestampMs = customType<{ data: Date; driverData: number }>({
  dataType: () => "bigint",
  toDriver: (value) => value.getTime(),
  fromDriver: (value) => new Date(Number(value)),
});

export const timestampSec = customType<{ data: Date; driverData: number }>({
  dataType: () => "bigint",
  toDriver: (value) => Math.floor(value.getTime() / 1000),
  fromDriver: (value) => new Date(Number(value) * 1000),
});

export const boolCol = customType<{ data: boolean; driverData: number }>({
  dataType: () => "tinyint(1)",
  toDriver: (value) => (value ? 1 : 0),
  fromDriver: (value) => Number(value) !== 0,
});

/** JSON stored as text, as `text({ mode: "json" })` did on D1. */
export function jsonText<T>(name: string) {
  return customType<{ data: T; driverData: string }>({
    dataType: () => "longtext",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) =>
      (typeof value === "string" ? JSON.parse(value) : value) as T,
  })(name);
}

/** Plain integers are bigint so ids and byte counts never narrow. */
export function bigintCol(name: string) {
  return bigint(name, { mode: "number" });
}

/** Primary keys, unique and indexed text: indexable in MySQL. */
export function varchar191(name: string) {
  return varchar(name, { length: 191 });
}

/** Free text with no index: as unbounded as D1's text was. */
export function longText(name: string) {
  return longtext(name);
}

export const createdAtSec = timestampSec("created_at")
  .notNull()
  .$defaultFn(() => new Date());

export const updatedAtSec = timestampSec("updated_at")
  .notNull()
  .$defaultFn(() => new Date())
  .$onUpdate(() => new Date());

export const autoincrementId = bigintCol("id").primaryKey().autoincrement();
