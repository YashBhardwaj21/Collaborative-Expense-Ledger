import { z } from "zod";
import { isValidCurrencyCode } from "../shared/currency/money";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) {
    return false;
  }

  const parts = dateStr.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

const nonEmptyStringSchema = z.string().trim().min(1);

const currencyCodeSchema = z
  .string()
  .refine(isValidCurrencyCode, {
    message: "Currency must be a valid 3-letter uppercase ISO 4217 code",
  });

const positiveMinorUnitsSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const nonNegativeMinorUnitsSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

const timestampSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

const isoDateSchema = z
  .string()
  .refine(isValidCalendarDate, {
    message: "Date must be a valid calendar date in YYYY-MM-DD format",
  });

export const localProfileSchema = z.object({
  id: z.literal("me"),
  displayName: nonEmptyStringSchema,
  upiVpa: nonEmptyStringSchema.optional(),
  deviceId: nonEmptyStringSchema,
  defaultCurrency: currencyCodeSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const friendSchema = z.object({
  id: nonEmptyStringSchema,
  name: nonEmptyStringSchema,
  upiVpa: nonEmptyStringSchema.optional(),
  archivedAt: timestampSchema.optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.optional(),
});

function hasUniqueItems(items: readonly string[]): boolean {
  return new Set(items).size === items.length;
}

export const groupSchema = z.object({
  id: nonEmptyStringSchema,
  name: nonEmptyStringSchema,
  type: z.enum(["trip", "flat", "dining", "custom"]),
  currency: currencyCodeSchema,
  simplifyDebts: z.boolean(),
  memberIds: z
    .array(nonEmptyStringSchema)
    .min(1, "Group must have at least one member")
    .refine(hasUniqueItems, {
      message: "Group memberIds must be unique",
    }),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.optional(),
});

export const expensePayerSchema = z.object({
  memberId: nonEmptyStringSchema,
  paidMinor: positiveMinorUnitsSchema,
});

export const expenseShareSchema = z.object({
  memberId: nonEmptyStringSchema,
  owedMinor: nonNegativeMinorUnitsSchema,
  inputValue: z.number().finite().optional(),
});

export const expenseSchema = z
  .object({
    id: nonEmptyStringSchema,
    groupId: nonEmptyStringSchema.optional(),
    description: nonEmptyStringSchema,
    totalMinor: positiveMinorUnitsSchema,
    currency: currencyCodeSchema,
    category: nonEmptyStringSchema,
    date: isoDateSchema,
    splitMode: z.enum(["equal", "exact", "percentage", "shares", "adjustment"]),
    payers: z.array(expensePayerSchema).min(1),
    shares: z.array(expenseShareSchema).min(1),
    note: z.string().optional(),
    isRefund: z.boolean().optional(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    deletedAt: timestampSchema.optional(),
  })
  .refine(
    (expense) => hasUniqueItems(expense.payers.map((p) => p.memberId)),
    {
      message: "Expense payers must have unique memberIds",
      path: ["payers"],
    },
  )
  .refine(
    (expense) => hasUniqueItems(expense.shares.map((s) => s.memberId)),
    {
      message: "Expense shares must have unique memberIds",
      path: ["shares"],
    },
  );

export const settlementSchema = z.object({
  id: nonEmptyStringSchema,
  groupId: nonEmptyStringSchema.optional(),
  fromMemberId: nonEmptyStringSchema,
  toMemberId: nonEmptyStringSchema,
  amountMinor: positiveMinorUnitsSchema,
  currency: currencyCodeSchema,
  method: z.enum(["upi", "cash", "bank", "other"]),
  status: z.literal("confirmed"),
  upiRef: nonEmptyStringSchema.optional(),
  confirmedAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.optional(),
});

export const createSettlementSchema = settlementSchema.extend({
  upiRef: nonEmptyStringSchema
    .max(35, "Reference ID must be 35 characters or fewer")
    .optional(),
});

export const expenseHistorySchema = z.object({
  historyId: nonEmptyStringSchema,
  expenseId: nonEmptyStringSchema,
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  snapshot: expenseSchema,
  changedAt: timestampSchema,
  reason: z.enum(["create", "edit", "delete", "restore"]),
}).refine((entry) => entry.expenseId === entry.snapshot.id, {
  message: "Expense history snapshot ID must match expenseId",
  path: ["snapshot", "id"],
});

export const changeLogEntrySchema = z.object({
  changeId: nonEmptyStringSchema,
  entityType: z.enum(["profile", "friend", "group", "expense", "settlement"]),
  entityId: nonEmptyStringSchema,
  op: z.enum(["CREATE", "EDIT", "DELETE", "RESTORE"]),
  actorId: nonEmptyStringSchema,
  deviceId: nonEmptyStringSchema,
  createdAt: timestampSchema,
});
