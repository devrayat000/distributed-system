import { pgSchema, varchar, text, numeric, timestamp, index } from "drizzle-orm/pg-core";

export const crmSchema = pgSchema("crm_domain");

export const accounts = crmSchema.table(
  "accounts",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    industry: varchar("industry", { length: 100 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    orgIdx: index("idx_crm_accounts_org").on(table.organizationId),
  })
);

export const leads = crmSchema.table(
  "leads",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    status: varchar("status", { length: 50 }).default("new"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    orgIdx: index("idx_crm_leads_org").on(table.organizationId),
  })
);

export const deals = crmSchema.table(
  "deals",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    accountId: varchar("account_id", { length: 255 }).references(() => accounts.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    amount: numeric("amount", { precision: 15, scale: 2 }).default("0.00").notNull(),
    status: varchar("status", { length: 50 }).default("qualification").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    orgIdx: index("idx_crm_deals_org").on(table.organizationId),
  })
);

export const activities = crmSchema.table(
  "activities",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    dealId: varchar("deal_id", { length: 255 }).references(() => deals.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 50 }).notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    orgIdx: index("idx_crm_activities_org").on(table.organizationId),
  })
);
