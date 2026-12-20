// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QRCode from "qrcode";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import { LedgerProvider } from "../../src/app/providers/LedgerProvider";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import { createExpense } from "../../src/database/repositories/expenseRepo";
import {
  createFriend,
  listActiveFriends,
} from "../../src/database/repositories/friendRepo";
import { createGroup } from "../../src/database/repositories/groupRepo";
import {
  getOrInitProfile,
  updateProfile,
} from "../../src/database/repositories/profileRepo";
import {
  listActiveSettlements,
  recordSettlement,
} from "../../src/database/repositories/settlementRepo";
import { SettlementsPage } from "../../src/modules/settlements/SettlementsPage";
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

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCK_QR"),
  },
}));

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
let upiClickGuard: ((event: MouseEvent) => void) | null = null;

beforeEach(async () => {
  vi.clearAllMocks();
  window.location.hash = "";
  upiClickGuard = (event: MouseEvent) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('a[href^="upi:"]') !== null
    ) {
      event.preventDefault();
    }
  };
  document.addEventListener("click", upiClickGuard);

  isolatedDb = createDatabase(`untangle-phase4-ui-${createId()}`);
  await isolatedDb.open();
  dbHolder.current = isolatedDb;
  await getOrInitProfile({ displayName: "Aarav Patel", defaultCurrency: "INR" });
});

afterEach(async () => {
  if (upiClickGuard) {
    document.removeEventListener("click", upiClickGuard);
    upiClickGuard = null;
  }
  vi.restoreAllMocks();
  cleanup();
  isolatedDb.close();
  await isolatedDb.delete();
  dbHolder.current = null;
});

function renderSettlements() {
  return render(
    <LedgerProvider>
      <SettlementsPage />
    </LedgerProvider>,
  );
}

describe("Phase 4 Settlements UI integration tests", () => {
  it("Test 1 & 2 & 3: Option A UPI redirect writes 0 records, Dismiss preserves debt, and Confirm Paid records RRN & updates history", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    const group = await createGroup({
      name: "Goa Road Trip",
      type: "trip",
      currency: "INR",
      simplifyDebts: true,
      memberIds: ["me", priya.id],
    });
    await createExpense({
      groupId: group.id,
      description: "Beach Shack Dinner",
      totalMinor: 120000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 120000 }],
      shares: [{ memberId: "me", owedMinor: 120000 }],
    });

    renderSettlements();

    const payLink = await screen.findByRole("link", {
      name: "Pay ₹1,200.00 via UPI",
    });
    const href = payLink.getAttribute("href");
    expect(href).toContain("upi://pay?pa=priya%40okicici");
    expect(href).toContain("am=1200.00");
    expect(href).toContain("cu=INR");

    // Test 1: Click Pay via UPI -> amber strip opens, 0 records written
    await user.click(payLink);
    expect(
      screen.getByText(
        "Redirected to UPI app. Confirm only after your transfer succeeds.",
      ),
    ).toBeInTheDocument();
    expect(await listActiveSettlements()).toHaveLength(0);

    // Test 2: Click Dismiss -> strip collapses, 0 records written, debt remains
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(
      screen.queryByText(
        "Redirected to UPI app. Confirm only after your transfer succeeds.",
      ),
    ).not.toBeInTheDocument();
    expect(await listActiveSettlements()).toHaveLength(0);
    expect(screen.getByText("-₹1,200.00")).toBeInTheDocument();

    // Test 3: Trigger redirect again, enter RRN, Mark Paid
    await user.click(
      screen.getByRole("link", { name: "Pay ₹1,200.00 via UPI" }),
    );
    await user.type(
      screen.getByPlaceholderText("UPI RRN / Reference ID (optional)"),
      "434512345678",
    );
    await user.click(
      screen.getByRole("button", { name: "Mark ₹1,200.00 Paid" }),
    );

    await waitFor(async () => {
      const saved = await listActiveSettlements();
      expect(saved).toHaveLength(1);
      expect(saved[0]?.status).toBe("confirmed");
      expect(saved[0]?.upiRef).toBe("434512345678");
      expect(saved[0]?.amountMinor).toBe(120000);
    });

    expect(await screen.findByText("All settled up")).toBeInTheDocument();
    const historySection = screen.getByRole("region", {
      name: "Settlement History",
    });
    expect(
      within(historySection).getByText("You paid Priya Sharma"),
    ).toBeInTheDocument();
    expect(
      within(historySection).getByText("RRN: 434512345678"),
    ).toBeInTheDocument();
  });

  it("Test 4: Partial payment via Settle / QR updates live QR URI and remaining queue balance", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Cab Split",
      totalMinor: 100000,
      currency: "INR",
      category: "travel",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 100000 }],
      shares: [{ memberId: "me", owedMinor: 100000 }],
    });

    renderSettlements();

    const settleQrBtn = await screen.findByRole("button", {
      name: "Settle / QR",
    });
    await user.click(settleQrBtn);

    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });
    const amountInput = within(dialog).getByLabelText("Amount *");
    expect(amountInput).toHaveValue("1000.00");

    await user.clear(amountInput);
    await user.type(amountInput, "400.00");

    await waitFor(() => {
      expect(QRCode.toDataURL).toHaveBeenCalledWith(
        expect.stringContaining("am=400.00"),
        expect.any(Object),
      );
    });

    const openUpiLink = within(dialog).getByRole("link", {
      name: "Open UPI App (₹400.00)",
    });
    expect(openUpiLink.getAttribute("href")).toContain("am=400.00");

    await user.click(
      within(dialog).getByRole("button", { name: "Mark ₹400.00 Paid" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Settle with Priya Sharma" }),
      ).not.toBeInTheDocument();
    });

    expect(
      await screen.findByRole("link", { name: "Pay ₹600.00 via UPI" }),
    ).toBeInTheDocument();
    expect(screen.getByText("-₹600.00")).toBeInTheDocument();
  });

  it("Test 5: Undo settlement soft-deletes record and restores full ₹1,000.00 balance", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Cab Split",
      totalMinor: 100000,
      currency: "INR",
      category: "travel",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 100000 }],
      shares: [{ memberId: "me", owedMinor: 100000 }],
    });
    await recordSettlement({
      fromMemberId: "me",
      toMemberId: priya.id,
      amountMinor: 40000,
      currency: "INR",
      method: "upi",
      status: "confirmed",
    });

    renderSettlements();

    expect(
      await screen.findByRole("link", { name: "Pay ₹600.00 via UPI" }),
    ).toBeInTheDocument();

    const historySection = screen.getByRole("region", {
      name: "Settlement History",
    });
    await user.click(within(historySection).getByRole("button", { name: "Undo" }));
    await user.click(
      within(historySection).getByRole("button", { name: "Confirm Undo" }),
    );

    expect(
      await screen.findByRole("link", { name: "Pay ₹1,000.00 via UPI" }),
    ).toBeInTheDocument();
    expect(await listActiveSettlements()).toHaveLength(0);
  });

  it("Test 6: Non-INR currency guard hides Pay via UPI button and omits UPI tab in modal", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "US Airport Shuttle",
      totalMinor: 4000,
      currency: "USD",
      category: "travel",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 4000 }],
      shares: [{ memberId: "me", owedMinor: 4000 }],
    });

    renderSettlements();

    const settleUpBtn = await screen.findByRole("button", {
      name: "Settle Up",
    });
    expect(screen.queryByText(/via UPI/i)).not.toBeInTheDocument();

    await user.click(settleUpBtn);

    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });
    expect(
      within(dialog).queryByRole("tab", { name: "UPI" }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Cash" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(dialog).getByRole("tab", { name: "Bank" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Other" })).toBeInTheDocument();
  });

  it("Test 7: Inline Save UPI ID inside SettleTransferModal persists VPA and reveals live QR without closing", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({ name: "Priya Sharma" });
    await createExpense({
      description: "Dinner",
      totalMinor: 50000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 50000 }],
      shares: [{ memberId: "me", owedMinor: 50000 }],
    });

    renderSettlements();

    await user.click(await screen.findByRole("button", { name: "Settle Up" }));
    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });

    await user.click(within(dialog).getByRole("tab", { name: "UPI" }));
    expect(
      within(dialog).getByText("No UPI ID saved for Priya Sharma."),
    ).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText("UPI ID for Priya Sharma"),
      "priya@okicici",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save UPI ID" }),
    );

    await waitFor(async () => {
      const friends = await listActiveFriends();
      expect(friends[0]?.upiVpa).toBe("priya@okicici");
    });

    expect(
      await within(dialog).findByRole("img", {
        name: "UPI QR code for Priya Sharma",
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Open UPI App (₹500.00)" }),
    ).toBeInTheDocument();
  });

  it("Test 8: Copy UPI ID and Copy Amount handle working clipboard and missing/rejecting clipboard gracefully", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Lunch",
      totalMinor: 25050,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 25050 }],
      shares: [{ memberId: "me", owedMinor: 25050 }],
    });

    renderSettlements();

    await user.click(await screen.findByRole("button", { name: "Settle / QR" }));
    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    await user.click(
      within(dialog).getByRole("button", { name: "Copy UPI ID" }),
    );
    expect(writeTextMock).toHaveBeenCalledWith("priya@okicici");
    expect(within(dialog).getByText("Copied")).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Copy Amount" }),
    );
    expect(writeTextMock).toHaveBeenCalledWith("250.50");

    // Missing clipboard does not throw
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Copy UPI ID" }),
    );
    expect(dialog).toBeInTheDocument();
  });

  it("Test 9: Cash/Bank/Other methods, Record Received (no Open UPI App), and third-party Record Settlement", async () => {
    const user = userEvent.setup();
    await updateProfile({ upiVpa: "aarav@okhdfcbank" });
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    const rahul = await createFriend({
      name: "Rahul Verma",
      upiVpa: "rahul@ybl",
    });
    const group = await createGroup({
      name: "Flat Expenses",
      type: "flat",
      currency: "INR",
      simplifyDebts: false,
      memberIds: ["me", priya.id, rahul.id],
    });

    // Priya owes me 900; Rahul owes Priya 500
    await createExpense({
      groupId: group.id,
      description: "Wifi",
      totalMinor: 90000,
      currency: "INR",
      category: "utilities",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: "me", paidMinor: 90000 }],
      shares: [{ memberId: priya.id, owedMinor: 90000 }],
    });
    await createExpense({
      groupId: group.id,
      description: "Electricity",
      totalMinor: 50000,
      currency: "INR",
      category: "utilities",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 50000 }],
      shares: [{ memberId: rahul.id, owedMinor: 50000 }],
    });

    renderSettlements();

    // Switch scope to group once groups finish loading
    await screen.findByRole("option", { name: "Flat Expenses" });
    await user.selectOptions(
      screen.getByLabelText("Settlement scope"),
      group.id,
    );

    // Incoming: Record Received from Priya -> switch to UPI tab -> QR shown, NO Open UPI App
    await user.click(
      await screen.findByRole("button", { name: "Record Received" }),
    );
    let dialog = screen.getByRole("dialog", {
      name: "Record Received from Priya Sharma",
    });
    await user.click(within(dialog).getByRole("tab", { name: "UPI" }));
    expect(
      within(dialog).getByText(
        "Show this QR to Priya Sharma to scan and pay you",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("img", { name: "UPI QR code for Aarav Patel" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText(/Open UPI App/i),
    ).not.toBeInTheDocument();

    // Record partial via Bank
    await user.click(within(dialog).getByRole("tab", { name: "Bank" }));
    const amountInput = within(dialog).getByLabelText("Amount *");
    await user.clear(amountInput);
    await user.type(amountInput, "300.00");
    await user.click(
      within(dialog).getByRole("button", { name: "Record ₹300.00 Received" }),
    );

    await waitFor(() => {
      expect(screen.getByText("+₹600.00")).toBeInTheDocument();
    });

    // Third-party: Record Settlement (Rahul -> Priya) -> NO Open UPI App on UPI tab, record via Cash
    await user.click(
      screen.getByRole("button", { name: "Record Settlement" }),
    );
    dialog = screen.getByRole("dialog", { name: "Record Settlement" });
    await user.click(within(dialog).getByRole("tab", { name: "UPI" }));
    expect(
      within(dialog).getByText("Scan to pay Priya Sharma"),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText(/Open UPI App/i),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("tab", { name: "Other" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Mark ₹500.00 Paid" }),
    );

    await waitFor(async () => {
      const saved = await listActiveSettlements();
      expect(saved.map((s) => s.method).sort()).toEqual(["bank", "other"]);
    });
  });

  it("Test 10: Overpayment shows inline amber warning and flips debt direction on confirm", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Snacks",
      totalMinor: 100000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 100000 }],
      shares: [{ memberId: "me", owedMinor: 100000 }],
    });

    renderSettlements();

    await user.click(await screen.findByRole("button", { name: "Settle / QR" }));
    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });
    const amountInput = within(dialog).getByLabelText("Amount *");
    await user.clear(amountInput);
    await user.type(amountInput, "1200.00");

    expect(
      within(dialog).getByText(
        "Exceeds current balance by ₹200.00 — recording this will reverse the remaining balance.",
      ),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Mark ₹1,200.00 Paid" }),
    );

    expect(await screen.findByText("Priya Sharma owes You")).toBeInTheDocument();
    expect(screen.getByText("+₹200.00")).toBeInTheDocument();
  });

  it("Test 11: Scope switching shows helper note vs simplified badge, and GroupDetailPane Settle Up pre-scopes SettlementsPage", async () => {
    const user = userEvent.setup();
    const alice = await createFriend({ name: "Alice" });
    const bob = await createFriend({ name: "Bob" });
    const group = await createGroup({
      name: "Manali Trip",
      type: "trip",
      currency: "INR",
      simplifyDebts: true,
      memberIds: ["me", alice.id, bob.id],
    });
    // Chain: me owes alice 600, alice owes bob 600 -> simplified to me->bob 600
    await createExpense({
      groupId: group.id,
      description: "Hotel",
      totalMinor: 60000,
      currency: "INR",
      category: "stay",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: alice.id, paidMinor: 60000 }],
      shares: [{ memberId: "me", owedMinor: 60000 }],
    });
    await createExpense({
      groupId: group.id,
      description: "Bus",
      totalMinor: 60000,
      currency: "INR",
      category: "travel",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: bob.id, paidMinor: 60000 }],
      shares: [{ memberId: alice.id, owedMinor: 60000 }],
    });

    render(<App />);

    // Navigate to Friends & Groups -> GroupDetailPane -> Settle Up
    await user.click(
      await screen.findByRole("link", { name: "Friends & Groups" }),
    );
    await user.click(await screen.findByRole("button", { name: "Settle Up" }));

    expect(window.location.hash).toBe("#settlements");
    const scopeSelect = await screen.findByLabelText("Settlement scope");
    expect(scopeSelect).toHaveValue(group.id);
    expect(
      screen.getByText("Simplified: 2 IOUs → 1 Transfers"),
    ).toBeInTheDocument();

    // Switch back to All Friends -> helper note appears
    await user.selectOptions(scopeSelect, "all-friends");
    expect(
      screen.getByText(
        "Logs a general settlement with this friend. Group-internal balances stay separate until settled inside each group.",
      ),
    ).toBeInTheDocument();
  });

  it("Test 12: Pending UPI confirmation uses initiated transfer snapshot (100) even if debt grows to 140, leaving 40", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Initial Coffee",
      totalMinor: 10000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 10000 }],
      shares: [{ memberId: "me", owedMinor: 10000 }],
    });

    // Render App so we can add a new expense via global "+ Add Expense" while strip is open
    render(<App />);
    await user.click(await screen.findByRole("link", { name: "Settlements" }));

    const payLink = await screen.findByRole("link", {
      name: "Pay ₹100.00 via UPI",
    });
    await user.click(payLink);

    // Add a ₹40.00 expense while the ₹100.00 confirmation strip is open
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    const expenseDialog = screen.getByRole("dialog", { name: "Add Expense" });
    await user.click(
      within(expenseDialog).getByRole("button", { name: "1-to-1 with Friend" }),
    );
    await user.type(
      within(expenseDialog).getByLabelText("Description *"),
      "Extra Tea",
    );
    await user.type(within(expenseDialog).getByLabelText("Amount *"), "80.00");
    await user.selectOptions(
      within(expenseDialog).getByLabelText("Single payer"),
      priya.id,
    );
    await user.click(
      within(expenseDialog).getByRole("button", { name: "Save Expense" }),
    );

    await waitFor(() => {
      expect(screen.getByText("-₹140.00")).toBeInTheDocument();
    });

    // Confirmation button still reflects initiated ₹100.00 snapshot, not ₹140.00
    await user.click(
      screen.getByRole("button", { name: "Mark ₹100.00 Paid" }),
    );

    await waitFor(async () => {
      const saved = await listActiveSettlements();
      expect(saved).toHaveLength(1);
      expect(saved[0]?.amountMinor).toBe(10000);
    });
    expect(await screen.findByText("-₹40.00")).toBeInTheDocument();
  });

  it("Test 13: SettleTransferModal hides stale QR image while new QR generation is pending", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Dinner",
      totalMinor: 100000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 100000 }],
      shares: [{ memberId: "me", owedMinor: 100000 }],
    });

    let resolveSecondQr!: (value: string) => void;
    const secondQrPromise = new Promise<string>((resolve) => {
      resolveSecondQr = resolve;
    });
    const toDataURLMock = vi.mocked(
      QRCode.toDataURL as unknown as (
        text: string,
        opts?: unknown,
      ) => Promise<string>,
    );
    toDataURLMock.mockImplementation((uri: string) =>
      uri.includes("am=400.00")
        ? secondQrPromise
        : Promise.resolve("data:image/png;base64,QR_1000"),
    );

    renderSettlements();

    await user.click(await screen.findByRole("button", { name: "Settle / QR" }));
    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });

    const firstImg = await within(dialog).findByRole("img", {
      name: "UPI QR code for Priya Sharma",
    });
    expect(firstImg).toHaveAttribute("src", "data:image/png;base64,QR_1000");

    const amountInput = within(dialog).getByLabelText("Amount *");
    await user.clear(amountInput);
    await user.type(amountInput, "400.00");

    // While second QR promise is still pending, stale QR_1000 must not be shown
    expect(
      within(dialog).queryByRole("img", {
        name: "UPI QR code for Priya Sharma",
      }),
    ).not.toBeInTheDocument();

    resolveSecondQr("data:image/png;base64,QR_400");
    const updatedImg = await within(dialog).findByRole("img", {
      name: "UPI QR code for Priya Sharma",
    });
    expect(updatedImg).toHaveAttribute("src", "data:image/png;base64,QR_400");
  });

  it("Test 14: SettleTransferModal surfaces refreshLedger failure without silently closing or double-submitting", async () => {
    const user = userEvent.setup();
    const priya = await createFriend({
      name: "Priya Sharma",
      upiVpa: "priya@okicici",
    });
    await createExpense({
      description: "Dinner",
      totalMinor: 100000,
      currency: "INR",
      category: "food",
      date: "2026-12-10",
      splitMode: "exact",
      payers: [{ memberId: priya.id, paidMinor: 100000 }],
      shares: [{ memberId: "me", owedMinor: 100000 }],
    });

    renderSettlements();

    await user.click(await screen.findByRole("button", { name: "Settle / QR" }));
    const dialog = screen.getByRole("dialog", {
      name: "Settle with Priya Sharma",
    });

    // Fail the next settlements.toArray() inside refreshLedger() after recordSettlement succeeds
    vi.spyOn(isolatedDb.settlements, "toArray").mockRejectedValueOnce(
      new Error("IndexedDB read failed"),
    );

    await user.click(
      within(dialog).getByRole("button", { name: "Mark ₹1,000.00 Paid" }),
    );

    expect(
      await within(dialog).findByText(
        "Settlement saved locally, but failed to refresh balances. Retry refresh to update the screen.",
      ),
    ).toBeInTheDocument();
    expect(await listActiveSettlements()).toHaveLength(1);
    expect(
      within(dialog).getByRole("button", { name: "Recorded" }),
    ).toBeDisabled();

    // Retry Refresh succeeds and closes modal
    await user.click(
      within(dialog).getByRole("button", { name: "Retry Refresh" }),
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Settle with Priya Sharma" }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText("All settled up")).toBeInTheDocument();
  });
});
