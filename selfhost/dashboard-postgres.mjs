import { and, eq } from "drizzle-orm";
import { integer, jsonb, pgSchema, text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { initialLayout, validLayout } from "./dashboard-store.mjs";

const layouts = pgSchema("zhiyu_private").table("dashboard_layouts", {
  workspace: text("workspace").primaryKey(),
  hidden: jsonb("hidden").notNull(),
  order: jsonb("panel_order"),
  revision: integer("revision").notNull(),
});
const fields = { hidden: layouts.hidden, revision: layouts.revision, order: layouts.order };

function readLayout({ hidden, revision, order }) {
  const layout = order == null ? { hidden, revision } : { hidden, revision, order };
  if (!validLayout(layout)) throw new Error("Invalid saved dashboard layout");
  return layout;
}

export function postgresDashboardStore(db, key) {
  const match = eq(layouts.workspace, key);
  return {
    async get() {
      const [value] = await db.select(fields).from(layouts).where(match);
      if (!value) return initialLayout();
      return readLayout(value);
    },
    async put({ hidden, revision, order }) {
      const next = { hidden, revision: revision + 1, ...(order && { order }) };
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
      return saved ? readLayout(saved) : null;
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
