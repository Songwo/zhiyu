import { and, eq } from "drizzle-orm";
import { integer, jsonb, pgSchema, text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { initialLayout, validLayout } from "./dashboard-store.mjs";

const layouts = pgSchema("zhiyu_private").table("dashboard_layouts", {
  workspace: text("workspace").primaryKey(),
  hidden: jsonb("hidden").notNull(),
  revision: integer("revision").notNull(),
});
const fields = { hidden: layouts.hidden, revision: layouts.revision };

export function postgresDashboardStore(db, key) {
  const match = eq(layouts.workspace, key);
  return {
    async get() {
      const [value] = await db.select(fields).from(layouts).where(match);
      if (!value) return initialLayout();
      if (!validLayout(value)) throw new Error("Invalid saved dashboard layout");
      return value;
    },
    async put({ hidden, revision }) {
      const next = { hidden, revision: revision + 1 };
      const query =
        revision === 0
          ? db
              .insert(layouts)
              .values({ workspace: key, ...next })
              .onConflictDoNothing()
          : db
              .update(layouts)
              .set(next)
              .where(and(match, eq(layouts.revision, revision)));
      const [saved] = await query.returning(fields);
      return saved ?? null;
    },
  };
}

export function openDashboardDatabase(connectionString, key) {
  const pool = new Pool({
    connectionString,
    max: 2,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  });
  pool.on("error", (error) => console.error("dashboard database", error.code));
  return { ...postgresDashboardStore(drizzle(pool), key), close: () => pool.end() };
}
