import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

export const crmSchema = pgSchema("crm_domain");

/**
 * Every table carries organization_id NOT NULL with an index, and every query
 * in this service filters on it (PROJECT_SPEC.md 4.3). Nothing here references
 * a table in another domain schema -- SKUs, invoices and stock stay behind
 * their own services' APIs.
 */

// -----------------------------------------------------------------------------
// Accounts -- the companies we sell to
// -----------------------------------------------------------------------------
export const accounts = crmSchema.table(
  "accounts",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    legalName: varchar("legal_name", { length: 255 }),
    industry: varchar("industry", { length: 100 }),
    website: varchar("website", { length: 255 }),
    phone: varchar("phone", { length: 50 }),
    email: varchar("email", { length: 255 }),
    billingAddress: text("billing_address"),
    shippingAddress: text("shipping_address"),
    ownerUserId: varchar("owner_user_id", { length: 255 }),
    status: varchar("status", { length: 32 }).notNull().default("prospect"),
    annualRevenue: numeric("annual_revenue", { precision: 15, scale: 2 }),
    employeeCount: integer("employee_count"),
    tags: text("tags").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_accounts_org").on(t.organizationId),
    index("idx_crm_accounts_org_name").on(t.organizationId, t.name),
  ],
);

// -----------------------------------------------------------------------------
// Contacts -- the people at those companies
// -----------------------------------------------------------------------------
export const contacts = crmSchema.table(
  "contacts",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    accountId: varchar("account_id", { length: 255 }).references(
      () => accounts.id,
      { onDelete: "cascade" },
    ),
    firstName: varchar("first_name", { length: 120 }).notNull(),
    lastName: varchar("last_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 50 }),
    title: varchar("title", { length: 120 }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_contacts_org").on(t.organizationId),
    index("idx_crm_contacts_account").on(t.organizationId, t.accountId),
  ],
);

// -----------------------------------------------------------------------------
// Leads -- unqualified interest, before it becomes an account and a deal
// -----------------------------------------------------------------------------
export const leads = crmSchema.table(
  "leads",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 50 }),
    company: varchar("company", { length: 255 }),
    source: varchar("source", { length: 64 }).notNull().default("web"),
    status: varchar("status", { length: 32 }).notNull().default("new"),
    score: integer("score").notNull().default(0),
    ownerUserId: varchar("owner_user_id", { length: 255 }),
    // Written by the convert endpoint; a lead converts at most once.
    convertedAccountId: varchar("converted_account_id", { length: 255 }),
    convertedContactId: varchar("converted_contact_id", { length: 255 }),
    convertedDealId: varchar("converted_deal_id", { length: 255 }),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_leads_org").on(t.organizationId),
    index("idx_crm_leads_org_status").on(t.organizationId, t.status),
  ],
);

// -----------------------------------------------------------------------------
// Deals -- the pipeline
// -----------------------------------------------------------------------------
export const DEAL_STAGES = [
  "qualification",
  "proposal",
  "negotiation",
  "closed_won",
  "closed_lost",
] as const;

export const deals = crmSchema.table(
  "deals",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    accountId: varchar("account_id", { length: 255 }).references(
      () => accounts.id,
      { onDelete: "set null" },
    ),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contacts.id,
      { onDelete: "set null" },
    ),
    title: varchar("title", { length: 255 }).notNull(),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull().default("0.00"),
    currency: varchar("currency", { length: 3 }).notNull().default("USD"),
    stage: varchar("stage", { length: 32 }).notNull().default("qualification"),
    probability: integer("probability").notNull().default(10),
    expectedCloseDate: date("expected_close_date"),
    ownerUserId: varchar("owner_user_id", { length: 255 }),
    lostReason: text("lost_reason"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_deals_org").on(t.organizationId),
    index("idx_crm_deals_org_stage").on(t.organizationId, t.stage),
    index("idx_crm_deals_account").on(t.organizationId, t.accountId),
  ],
);

// -----------------------------------------------------------------------------
// Activities -- calls, emails, meetings and tasks against any CRM record
// -----------------------------------------------------------------------------
export const activities = crmSchema.table(
  "activities",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    // Polymorphic on purpose: an activity hangs off a deal, lead, account or
    // contact, and a nullable FK per type would be four columns of nulls.
    subjectType: varchar("subject_type", { length: 32 }).notNull(),
    subjectId: varchar("subject_id", { length: 255 }).notNull(),
    type: varchar("type", { length: 32 }).notNull().default("task"),
    subject: varchar("subject", { length: 255 }).notNull(),
    description: text("description"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    assigneeUserId: varchar("assignee_user_id", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_activities_org").on(t.organizationId),
    index("idx_crm_activities_subject").on(t.organizationId, t.subjectType, t.subjectId),
    index("idx_crm_activities_due").on(t.organizationId, t.dueAt),
  ],
);

// -----------------------------------------------------------------------------
// Notes
// -----------------------------------------------------------------------------
export const notes = crmSchema.table(
  "notes",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    subjectType: varchar("subject_type", { length: 32 }).notNull(),
    subjectId: varchar("subject_id", { length: 255 }).notNull(),
    body: text("body").notNull(),
    authorUserId: varchar("author_user_id", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_notes_org").on(t.organizationId),
    index("idx_crm_notes_subject").on(t.organizationId, t.subjectType, t.subjectId),
  ],
);

// -----------------------------------------------------------------------------
// Quotes -- the hand-off from CRM into fulfilment and billing
// -----------------------------------------------------------------------------
export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "accepted",
  "rejected",
  "expired",
] as const;

export const quotes = crmSchema.table(
  "quotes",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    accountId: varchar("account_id", { length: 255 }).references(
      () => accounts.id,
      { onDelete: "set null" },
    ),
    dealId: varchar("deal_id", { length: 255 }).references(() => deals.id, {
      onDelete: "set null",
    }),
    quoteNumber: varchar("quote_number", { length: 64 }).notNull(),
    status: varchar("status", { length: 32 }).notNull().default("draft"),
    currency: varchar("currency", { length: 3 }).notNull().default("USD"),
    subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull().default("0.00"),
    discountTotal: numeric("discount_total", { precision: 15, scale: 2 }).notNull().default("0.00"),
    taxTotal: numeric("tax_total", { precision: 15, scale: 2 }).notNull().default("0.00"),
    total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0.00"),
    validUntil: date("valid_until"),
    notes: text("notes"),
    /** Backfilled by the document service once the PDF job finishes. */
    documentId: varchar("document_id", { length: 255 }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_quotes_org").on(t.organizationId),
    index("idx_crm_quotes_org_status").on(t.organizationId, t.status),
    index("idx_crm_quotes_deal").on(t.organizationId, t.dealId),
  ],
);

export const quoteLineItems = crmSchema.table(
  "quote_line_items",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    quoteId: varchar("quote_id", { length: 255 })
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    // A code, not a foreign key: SKUs live in inventory_domain, and this
    // service is not permitted to join across schemas.
    skuCode: varchar("sku_code", { length: 64 }),
    description: varchar("description", { length: 500 }).notNull(),
    quantity: numeric("quantity", { precision: 15, scale: 3 }).notNull().default("1"),
    unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull().default("0.00"),
    discountPct: numeric("discount_pct", { precision: 5, scale: 2 }).notNull().default("0.00"),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("0.00"),
    lineTotal: numeric("line_total", { precision: 15, scale: 2 }).notNull().default("0.00"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_crm_quote_lines_org").on(t.organizationId),
    index("idx_crm_quote_lines_quote").on(t.quoteId, t.position),
  ],
);

export type Account = typeof accounts.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type Note = typeof notes.$inferSelect;
export type Quote = typeof quotes.$inferSelect;
export type QuoteLineItem = typeof quoteLineItems.$inferSelect;
