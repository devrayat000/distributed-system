import { z } from "zod";
import {
  DEAL_STAGES,
  QUOTE_STATUSES,
  accounts,
  activities,
  contacts,
  deals,
  leads,
  notes,
  quotes,
} from "./schema.js";
import type { CrudConfig } from "./lib.js";

const nullableString = (max: number) => z.string().max(max).nullish();
const money = z.union([z.number(), z.string()]).transform((v) => String(v));

// Spelled out rather than z.email()/z.iso.date(), whose names moved between
// zod majors; a regex here is stable whichever minor resolves.
const emailish = z.string().regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "invalid email");
const dateish = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

// -----------------------------------------------------------------------------
// Accounts
// -----------------------------------------------------------------------------
const accountFields = {
  name: z.string().min(1).max(255),
  legalName: nullableString(255),
  industry: nullableString(100),
  website: nullableString(255),
  phone: nullableString(50),
  email: emailish.nullish(),
  billingAddress: z.string().nullish(),
  shippingAddress: z.string().nullish(),
  ownerUserId: nullableString(255),
  status: z.enum(["prospect", "active", "churned"]).default("prospect"),
  annualRevenue: money.nullish(),
  employeeCount: z.number().int().nonnegative().nullish(),
  tags: z.array(z.string()).nullish(),
};

export const accountResource: CrudConfig = {
  table: accounts,
  columns: accounts,
  key: "accounts",
  idPrefix: "acc",
  create: z.object(accountFields),
  update: z.object(accountFields).partial(),
  searchable: [accounts.name, accounts.industry, accounts.email],
  sortable: { name: accounts.name, created_at: accounts.createdAt, status: accounts.status },
  filters: { status: accounts.status, industry: accounts.industry },
};

// -----------------------------------------------------------------------------
// Contacts
// -----------------------------------------------------------------------------
const contactFields = {
  accountId: nullableString(255),
  firstName: z.string().min(1).max(120),
  lastName: z.string().min(1).max(120),
  email: emailish.nullish(),
  phone: nullableString(50),
  title: nullableString(120),
  isPrimary: z.boolean().default(false),
};

export const contactResource: CrudConfig = {
  table: contacts,
  columns: contacts,
  key: "contacts",
  idPrefix: "con",
  create: z.object(contactFields),
  update: z.object(contactFields).partial(),
  searchable: [contacts.firstName, contacts.lastName, contacts.email],
  sortable: { last_name: contacts.lastName, created_at: contacts.createdAt },
  filters: { account_id: contacts.accountId },
};

// -----------------------------------------------------------------------------
// Leads
// -----------------------------------------------------------------------------
const leadFields = {
  name: z.string().min(1).max(255),
  email: emailish,
  phone: nullableString(50),
  company: nullableString(255),
  source: z.enum(["web", "referral", "event", "outbound", "partner"]).default("web"),
  status: z
    .enum(["new", "contacted", "qualified", "unqualified", "converted"])
    .default("new"),
  score: z.number().int().min(0).max(100).default(0),
  ownerUserId: nullableString(255),
};

export const leadResource: CrudConfig = {
  table: leads,
  columns: leads,
  key: "leads",
  idPrefix: "lead",
  create: z.object(leadFields),
  update: z.object(leadFields).partial(),
  searchable: [leads.name, leads.email, leads.company],
  sortable: { name: leads.name, score: leads.score, created_at: leads.createdAt },
  filters: { status: leads.status, source: leads.source },
};

// -----------------------------------------------------------------------------
// Deals
// -----------------------------------------------------------------------------
const dealFields = {
  accountId: nullableString(255),
  contactId: nullableString(255),
  title: z.string().min(1).max(255),
  amount: money.default("0.00"),
  currency: z.string().length(3).default("USD"),
  stage: z.enum(DEAL_STAGES).default("qualification"),
  probability: z.number().int().min(0).max(100).default(10),
  expectedCloseDate: dateish.nullish(),
  ownerUserId: nullableString(255),
  lostReason: z.string().nullish(),
};

export const dealResource: CrudConfig = {
  table: deals,
  columns: deals,
  key: "deals",
  idPrefix: "deal",
  // Stage transitions run through PATCH /deals/:id/stage so the closed_won
  // event fires exactly once; plain create/update leave the stage alone.
  create: z.object(dealFields),
  update: z.object(dealFields).omit({ stage: true }).partial(),
  searchable: [deals.title],
  sortable: {
    title: deals.title,
    amount: deals.amount,
    created_at: deals.createdAt,
    expected_close_date: deals.expectedCloseDate,
  },
  filters: { stage: deals.stage, account_id: deals.accountId, owner_user_id: deals.ownerUserId },
};

// -----------------------------------------------------------------------------
// Activities
// -----------------------------------------------------------------------------
const activityFields = {
  subjectType: z.enum(["account", "contact", "lead", "deal", "quote"]),
  subjectId: z.string().min(1).max(255),
  type: z.enum(["call", "email", "meeting", "task"]).default("task"),
  subject: z.string().min(1).max(255),
  description: z.string().nullish(),
  dueAt: z.coerce.date().nullish(),
  completedAt: z.coerce.date().nullish(),
  assigneeUserId: nullableString(255),
};

export const activityResource: CrudConfig = {
  table: activities,
  columns: activities,
  key: "activities",
  idPrefix: "act",
  create: z.object(activityFields),
  update: z.object(activityFields).partial(),
  searchable: [activities.subject],
  sortable: { due_at: activities.dueAt, created_at: activities.createdAt },
  filters: {
    subject_type: activities.subjectType,
    subject_id: activities.subjectId,
    type: activities.type,
    assignee_user_id: activities.assigneeUserId,
  },
};

// -----------------------------------------------------------------------------
// Notes
// -----------------------------------------------------------------------------
const noteFields = {
  subjectType: z.enum(["account", "contact", "lead", "deal", "quote"]),
  subjectId: z.string().min(1).max(255),
  body: z.string().min(1),
  authorUserId: nullableString(255),
};

export const noteResource: CrudConfig = {
  table: notes,
  columns: notes,
  key: "notes",
  idPrefix: "note",
  create: z.object(noteFields),
  update: z.object(noteFields).partial(),
  searchable: [notes.body],
  sortable: { created_at: notes.createdAt },
  filters: { subject_type: notes.subjectType, subject_id: notes.subjectId },
};

// -----------------------------------------------------------------------------
// Quotes -- totals are derived from the line items, never accepted from the
// client, so a quote can never disagree with what it is made of.
// -----------------------------------------------------------------------------
const quoteFields = {
  accountId: nullableString(255),
  dealId: nullableString(255),
  currency: z.string().length(3).default("USD"),
  validUntil: dateish.nullish(),
  notes: z.string().nullish(),
};

export const quoteResource: CrudConfig = {
  table: quotes,
  columns: quotes,
  key: "quotes",
  idPrefix: "qte",
  create: z.object(quoteFields),
  update: z.object(quoteFields).partial(),
  // The quote number is sequential per organization and unique
  // (uq_crm_quotes_number), so it is issued here rather than trusted from the
  // client. Totals stay at their 0.00 defaults until lines are added.
  beforeCreate: async (organizationId) => ({
    quoteNumber: await nextQuoteNumber(organizationId),
    status: "draft",
  }),
  searchable: [quotes.quoteNumber],
  sortable: { quote_number: quotes.quoteNumber, total: quotes.total, created_at: quotes.createdAt },
  filters: { status: quotes.status, account_id: quotes.accountId, deal_id: quotes.dealId },
};

export const quoteLineSchema = z.object({
  skuCode: nullableString(64),
  description: z.string().min(1).max(500),
  quantity: money.default("1"),
  unitPrice: money.default("0.00"),
  discountPct: money.default("0.00"),
  taxRate: money.default("0.00"),
});

export const dealStageSchema = z.object({
  stage: z.enum(DEAL_STAGES),
  lostReason: z.string().nullish(),
});

export const quoteStatusSchema = z.object({
  status: z.enum(QUOTE_STATUSES),
});

export const leadConvertSchema = z.object({
  createDeal: z.boolean().default(true),
  dealTitle: z.string().max(255).optional(),
  dealAmount: money.optional(),
});

/**
 * QT-000001, per organization.
 *
 * Counting rows is fine at this scale and avoids a sequence per tenant; the
 * unique index is what actually guarantees correctness, and a collision under
 * concurrent creates surfaces as a 409 rather than a duplicate number.
 */
async function nextQuoteNumber(organizationId: string) {
  const { db } = await import("./db.js");
  const { count, eq } = await import("drizzle-orm");
  const [row] = await db
    .select({ n: count() })
    .from(quotes)
    .where(eq(quotes.organizationId, organizationId));
  return `QT-${String((row?.n ?? 0) + 1).padStart(6, "0")}`;
}
