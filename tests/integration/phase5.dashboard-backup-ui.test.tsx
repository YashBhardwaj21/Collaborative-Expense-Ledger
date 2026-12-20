// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import { exportLedgerBackup } from "../../src/database/repositories/backupRepo";
import { createExpense } from "../../src/database/repositories/expenseRepo";
import { createFriend } from "../../src/database/repositories/friendRepo";
import { createGroup } from "../../src/database/repositories/groupRepo";
import { getOrInitProfile } from "../../src/database/repositories/profileRepo";
import { recordSettlement } from "../../src/database/repositories/settlementRepo";
import { createId } from "../../src/shared/id/id";

const dbHolder = vi.hoisted(() => ({
  current: null as SplitLocalCoreDB | null,
}));

vi.mock("../../src/database/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/database/db")>();
  const dbProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        const instance = dbHolder.current;
        if (!instance) {
          throw new Error("Test database not initialized");
        }
        const value = Reflect.get(instance, prop, instance);
        return typeof value === "function" ? value.bind(instance) : value;
      },
    },
  ) as SplitLocalCoreDB;

  return {
    ...actual,
    db: dbProxy,
  };
});

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        query.includes("min-width: 1024px") ||
        query.includes("min-width: 768px"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

let isolatedDb: SplitLocalCoreDB;

beforeEach(async () => {
  vi.clearAllMocks();
  window.location.hash = "#dashboard";
  isolatedDb = createDatabase(`untangle-phase5-ui-${createId()}`);
  await isolatedDb.open();
  dbHolder.current = isolatedDb;
  await getOrInitProfile({
    displayName: "Aarav Patel",
    defaultCurrency: "INR",
    upiVpa: "aarav@okhdfcbank",
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  cleanup();
  isolatedDb.close();
  await isolatedDb.delete();
  dbHolder.current = null;
});

function makeJsonFile(name: string, payload: unknown): File {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  const file = new File([text], name, { type: "application/json" });
  Object.defineProperty(file, "text", {
    value: async () => text,
  });
  return file;
}

describe("Phase 5 Dashboard & Backup UI integration tests", () => {
  it("displays currency-bucketed KPIs, live Global Search, Copy Summary, and Settle deep-link", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    const gInr = await createGroup({
      name: "Goa Road Trip",
      type: "trip",
      currency: "INR",
      simplifyDebts: true,
      memberIds: ["me", priya.id],
    });
    const gUsd = await createGroup({
      name: "Tokyo Weekend",
      type: "trip",
      currency: "USD",
      simplifyDebts: true,
      memberIds: ["me", priya.id],
    });

    await createExpense({
      groupId: gInr.id,
      description: "Baga Beach Dinner",
      totalMinor: 690000,
      currency: "INR",
      category: "food",
      date: "2026-12-11",
      note: "Seafood platter",
      splitMode: "exact",
      payers: [{ memberId: "me", paidMinor: 690000 }],
      shares: [
        { memberId: "me", owedMinor: 345000 },
        { memberId: priya.id, owedMinor: 345000 },
      ],
    });
    await createExpense({
      groupId: gUsd.id,
      description: "Shinjuku Ramen",
      totalMinor: 4500,
      currency: "USD",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: "me", paidMinor: 4500 }],
      shares: [{ memberId: priya.id, owedMinor: 4500 }],
    });
    await recordSettlement({
      groupId: gInr.id,
      fromMemberId: priya.id,
      toMemberId: "me",
      amountMinor: 45000,
      currency: "INR",
      method: "upi",
      status: "confirmed",
    });

    render(<App />);

    // 1. Currency-bucketed KPI cards show separate INR & USD without summing
    const balanceSummary = await screen.findByRole("region", {
      name: "Balance summary",
    });
    expect(within(balanceSummary).getAllByText("+₹3,000.00").length).toBeGreaterThanOrEqual(1);
    expect(within(balanceSummary).getAllByText("+$45.00").length).toBeGreaterThanOrEqual(1);

    // 2. Global Search filters by note and clicking opens ExpenseDetailDrawer
    const searchInput = screen.getByLabelText(
      "Search expenses, notes, categories, or friends",
    );
    await user.type(searchInput, "Seafood");

    const resultsRegion = screen.getByRole("region", { name: "Search results" });
    expect(
      within(resultsRegion).getByText("1 match for \"Seafood\""),
    ).toBeInTheDocument();
    await user.click(
      within(resultsRegion).getByRole("button", { name: /Baga Beach Dinner/i }),
    );

    expect(window.location.hash).toBe("#expenses");
    expect(await screen.findByText("Seafood platter")).toBeInTheDocument();

    // Return to Dashboard
    const sidebar = screen.getByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(within(sidebar).getByRole("link", { name: "Dashboard" }));

    // 3. Copy Summary copies formatted text summary
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const activeGroupsRegion = await screen.findByRole("region", {
      name: "Active Groups",
    });
    const copyButtons = within(activeGroupsRegion).getAllByRole("button", {
      name: "Copy Summary",
    });
    await user.click(copyButtons[0]!);

    expect(writeTextMock).toHaveBeenCalledTimes(1);
    const copiedText = writeTextMock.mock.calls[0]?.[0] as string;
    expect(copiedText).toContain("Goa Road Trip — Untangle Summary");
    expect(copiedText).toContain("Total Spend: ₹6,900.00");
    expect(copiedText).toContain("Priya Sharma owes Aarav Patel: ₹3,000.00");
    expect(copiedText).toContain("(UPI: aarav@okhdfcbank)");

    // 4. Settle button navigates to #settlements pre-scoped to that group
    const settleButtons = within(activeGroupsRegion).getAllByRole("button", {
      name: "Settle",
    });
    await user.click(settleButtons[1]!);

    expect(window.location.hash).toBe("#settlements");
    const scopeSelect = await screen.findByLabelText("Settlement scope");
    expect(scopeSelect).toHaveValue(gUsd.id);
  });

  it("validates backup JSON, previews counts, merges idempotently, and replaces after confirmation", async () => {
    const user = userEvent.setup();

    // Seed a separate DB to export a clean backup payload
    const sourceDb = createDatabase(`untangle-phase5-src-${createId()}`);
    await sourceDb.open();
    await getOrInitProfile(
      { displayName: "Aarav Patel", defaultCurrency: "INR" },
      sourceDb,
    );
    const priya = await createFriend({ name: "Priya Sharma" }, sourceDb);
    const group = await createGroup(
      {
        name: "Backup Trip",
        type: "trip",
        currency: "INR",
        simplifyDebts: true,
        memberIds: ["me", priya.id],
      },
      sourceDb,
    );
    await createExpense(
      {
        groupId: group.id,
        description: "Train Tickets",
        totalMinor: 200000,
        currency: "INR",
        category: "travel",
        date: "2026-12-10",
        splitMode: "exact",
        payers: [{ memberId: priya.id, paidMinor: 200000 }],
        shares: [
          { memberId: "me", owedMinor: 100000 },
          { memberId: priya.id, owedMinor: 100000 },
        ],
      },
      sourceDb,
    );
    const validBackup = await exportLedgerBackup(sourceDb);
    sourceDb.close();
    await sourceDb.delete();

    // Also add a local-only friend in isolatedDb so we can verify Merge keeps it and Replace wipes it
    await createFriend({ name: "Local Only Friend" });

    render(<App />);
    const sidebar = await screen.findByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(within(sidebar).getByRole("link", { name: "Settings" }));

    const backupSection = await screen.findByRole("region", {
      name: "Backup & Data Portability",
    });
    const fileInput = backupSection.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    // 1. Malformed JSON shows validation error
    await user.upload(fileInput, makeJsonFile("bad.json", "{not-json"));
    expect(
      await within(backupSection).findByText("Backup validation failed:"),
    ).toBeInTheDocument();

    // 2. Valid JSON shows preview counts
    await user.upload(fileInput, makeJsonFile("backup.json", validBackup));
    expect(
      await within(backupSection).findByText(
        "1 friends · 1 groups · 1 expenses · 0 settlements",
      ),
    ).toBeInTheDocument();

    // 3. Merge Into Current Vault -> adds records and keeps Local Only Friend
    await user.click(
      within(backupSection).getByRole("button", {
        name: "Merge Into Current Vault",
      }),
    );
    expect(
      await within(backupSection).findByText(/Imported: \d+ added,/),
    ).toBeInTheDocument();
    expect(await isolatedDb.friends.count()).toBe(2);

    // Re-uploading and merging again is idempotent (0 added, 0 updated)
    await user.upload(fileInput, makeJsonFile("backup.json", validBackup));
    await user.click(
      within(backupSection).getByRole("button", {
        name: "Merge Into Current Vault",
      }),
    );
    expect(
      await within(backupSection).findByText(/Imported: 0 added, 0 updated,/),
    ).toBeInTheDocument();

    // 4. Replace Entire Vault -> requires inline confirmation and removes Local Only Friend
    await user.upload(fileInput, makeJsonFile("backup.json", validBackup));
    await user.click(
      within(backupSection).getByRole("button", {
        name: "Replace Entire Vault",
      }),
    );
    expect(
      within(backupSection).getByText(
        "This overwrites your current local records. Continue?",
      ),
    ).toBeInTheDocument();

    await user.click(
      within(backupSection).getByRole("button", { name: "Confirm Replace" }),
    );
    expect(
      await within(backupSection).findByText(/Imported: \d+ added, 0 updated, 0 skipped/),
    ).toBeInTheDocument();
    expect(await isolatedDb.friends.count()).toBe(1);
  });
});
