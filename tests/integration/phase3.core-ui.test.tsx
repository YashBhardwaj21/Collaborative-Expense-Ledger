// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase, type SplitLocalCoreDB } from "../../src/database/db";
import { getProfile } from "../../src/database/repositories/profileRepo";
import { createId } from "../../src/shared/id/id";
import { App } from "../../src/app/App";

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
      matches: query.includes("min-width: 1024px") || query.includes("min-width: 768px"),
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
  window.location.hash = "";
  isolatedDb = createDatabase(`untangle-ui-test-${createId()}`);
  await isolatedDb.open();
  dbHolder.current = isolatedDb;
});

afterEach(async () => {
  cleanup();
  isolatedDb.close();
  await isolatedDb.delete();
  dbHolder.current = null;
});

async function completeOnboarding(
  user: ReturnType<typeof userEvent.setup>,
  options: { name?: string; upi?: string } = {},
) {
  const title = await screen.findByText("Set up your local profile");
  expect(title).toBeInTheDocument();

  await user.type(
    screen.getByLabelText(/Display Name/i),
    options.name ?? "Aarav Patel",
  );
  if (options.upi) {
    await user.type(screen.getByLabelText(/Optional UPI ID/i), options.upi);
  }
  await user.click(screen.getByRole("button", { name: "Start Using Untangle" }));

  await waitFor(() => {
    expect(screen.queryByText("Set up your local profile")).not.toBeInTheDocument();
  });
}

describe("Phase 3 Core UI integration tests", () => {
  it("Test 1: completes first-run onboarding, persists profile, and shows UPI Added in Settings", async () => {
    const user = userEvent.setup();
    render(<App />);

    await completeOnboarding(user, {
      name: "Aarav Patel",
      upi: "aarav@okhdfcbank",
    });

    const persisted = await getProfile(isolatedDb);
    expect(persisted?.displayName).toBe("Aarav Patel");
    expect(persisted?.upiVpa).toBe("aarav@okhdfcbank");
    expect(persisted?.defaultCurrency).toBe("INR");

    const sidebar = screen.getByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(within(sidebar).getByRole("link", { name: "Settings" }));

    expect(await screen.findByText("Aarav Patel")).toBeInTheDocument();
    expect(screen.getByText("aarav@okhdfcbank")).toBeInTheDocument();
    expect(screen.getByText("UPI Added")).toBeInTheDocument();
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
  });

  it("Test 2: creates friend & group, blocks referenced friend deletion with Archive Instead, and blocks removeMember", async () => {
    const user = userEvent.setup();
    render(<App />);
    await completeOnboarding(user, { name: "Aarav" });

    const sidebar = screen.getByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(
      within(sidebar).getByRole("link", { name: "Friends & Groups" }),
    );

    // Switch to Friends tab and create Priya
    await user.click(await screen.findByRole("tab", { name: "Friends" }));
    const friendInspector = screen.getByRole("complementary", {
      name: "Friend inspector",
    });
    await user.type(
      within(friendInspector).getByLabelText(/Display Name/i),
      "Priya Sharma",
    );
    await user.type(
      within(friendInspector).getByLabelText(/Optional UPI ID/i),
      "priya@okicici",
    );
    await user.click(
      within(friendInspector).getByRole("button", { name: "Add Friend" }),
    );

    expect(await screen.findByText("Priya Sharma")).toBeInTheDocument();
    expect(screen.getByText("UPI Added")).toBeInTheDocument();

    // Switch to Groups tab and create Goa Trip with Priya
    await user.click(screen.getByRole("tab", { name: "Groups" }));
    await user.click(screen.getByRole("button", { name: /New Group/i }));

    const groupDialog = await screen.findByRole("dialog");
    await user.type(
      within(groupDialog).getByLabelText(/Group Name/i),
      "Goa Trip",
    );
    await user.click(within(groupDialog).getByLabelText("Priya Sharma"));
    await user.click(
      within(groupDialog).getByRole("button", { name: "Create Group" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("heading", { name: "Goa Trip" })).toBeInTheDocument();

    // Add an expense in Goa Trip referencing Priya
    await user.click(
      within(
        screen.getByRole("region", { name: "Goa Trip details" }),
      ).getByRole("button", { name: "Add Expense" }),
    );
    const expDialog = await screen.findByRole("dialog");
    await user.type(
      within(expDialog).getByLabelText(/Description/i),
      "Shack Dinner",
    );
    await user.type(within(expDialog).getByLabelText(/Amount/i), "1000.00");
    await user.click(
      within(expDialog).getByRole("button", { name: "Save Expense" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Attempting to remove Priya from Goa Trip should show inline integrity error
    const detailPane = screen.getByRole("region", { name: "Goa Trip details" });
    const removeButtons = within(detailPane).getAllByRole("button", {
      name: "Remove",
    });
    await user.click(removeButtons[1]!);
    expect(
      await within(detailPane).findByRole("alert"),
    ).toHaveTextContent(/referenced by active expenses/i);

    // Attempting to delete Priya in Friends tab should show Archive Instead alert
    await user.click(screen.getByRole("tab", { name: "Friends" }));
    await user.click(
      screen.getByRole("button", { name: "Delete Priya Sharma" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Cannot delete Priya Sharma/i);
    expect(
      within(alert).getByRole("button", { name: "Archive Instead" }),
    ).toBeInTheDocument();
  });

  it("Test 3: adds expenses across 3 split modes (multi-payer + negative adjustment) and renders separate INR & USD pills", async () => {
    const user = userEvent.setup();
    render(<App />);
    await completeOnboarding(user, { name: "Aarav" });

    const sidebar = screen.getByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(
      within(sidebar).getByRole("link", { name: "Friends & Groups" }),
    );

    // Create Priya
    await user.click(screen.getByRole("tab", { name: "Friends" }));
    const friendInspector = screen.getByRole("complementary", {
      name: "Friend inspector",
    });
    await user.type(
      within(friendInspector).getByLabelText(/Display Name/i),
      "Priya",
    );
    await user.click(
      within(friendInspector).getByRole("button", { name: "Add Friend" }),
    );
    await screen.findByText("Priya");

    // Create INR Group
    await user.click(screen.getByRole("tab", { name: "Groups" }));
    await user.click(screen.getByRole("button", { name: /New Group/i }));
    const gDialog = await screen.findByRole("dialog");
    await user.type(within(gDialog).getByLabelText(/Group Name/i), "Trip INR");
    await user.click(within(gDialog).getByLabelText("Priya"));
    await user.click(within(gDialog).getByRole("button", { name: "Create Group" }));
    await screen.findByRole("heading", { name: "Trip INR" });

    // 1. Equal split INR 1000 (me paid 1000 -> Priya owes me +500.00 INR)
    const detailPanePre = screen.getByRole("region", {
      name: "Trip INR details",
    });
    await user.click(
      within(detailPanePre).getByRole("button", { name: "Add Expense" }),
    );
    let expDialog = await screen.findByRole("dialog");
    await user.type(within(expDialog).getByLabelText(/Description/i), "Taxi");
    await user.type(within(expDialog).getByLabelText(/Amount/i), "1000");
    await user.click(within(expDialog).getByRole("button", { name: "Save Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 2. Multi-payer + Adjustment split with negative adjustment (INR 1000)
    // Payers: me 700, Priya 300. Adjustments: me -100, Priya +100 -> R=1000 -> base 500 each -> final me: 400, Priya: 600
    // Net change for me: +700 - 400 = +300. Total INR net for me: +500 + 300 = +800.00
    await user.click(
      within(
        screen.getByRole("region", { name: "Trip INR details" }),
      ).getByRole("button", { name: "Add Expense" }),
    );
    expDialog = await screen.findByRole("dialog");
    await user.type(within(expDialog).getByLabelText(/Description/i), "Hotel");
    await user.type(within(expDialog).getByLabelText(/Amount/i), "1000");

    await user.click(
      within(expDialog).getByRole("switch", { name: "Multiple payers" }),
    );
    await user.type(
      within(expDialog).getByLabelText(/Amount paid by You \(Aarav\)/i),
      "700",
    );
    await user.type(
      within(expDialog).getByLabelText(/Amount paid by Priya/i),
      "300",
    );

    await user.click(within(expDialog).getByRole("tab", { name: "Adjustment" }));
    await user.type(
      within(expDialog).getByLabelText(/adjustment value for You \(Aarav\)/i),
      "-100",
    );
    await user.type(
      within(expDialog).getByLabelText(/adjustment value for Priya/i),
      "100",
    );
    await user.click(within(expDialog).getByRole("button", { name: "Save Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Verify GroupDetailPane shows +₹800.00 (summary + You row) and -₹800.00 (Priya row)
    const detailPane = screen.getByRole("region", { name: "Trip INR details" });
    expect(within(detailPane).getAllByText("+₹800.00")).toHaveLength(2);
    expect(within(detailPane).getByText("-₹800.00")).toBeInTheDocument();

    // 3. 1-to-1 Exact split USD 50 (Priya paid 50, split me 30, Priya 20 -> me owes Priya -$30.00)
    await user.click(
      within(detailPane).getByRole("button", { name: "Add Expense" }),
    );
    expDialog = await screen.findByRole("dialog");
    await user.click(
      within(expDialog).getByRole("button", { name: "1-to-1 with Friend" }),
    );
    await user.selectOptions(
      within(expDialog).getByLabelText("Currency"),
      "USD",
    );
    await user.type(within(expDialog).getByLabelText(/Description/i), "Airport Coffee");
    await user.type(within(expDialog).getByLabelText(/Amount/i), "50");
    await user.selectOptions(
      within(expDialog).getByLabelText("Single payer"),
      (await isolatedDb.friends.toArray())[0]!.id,
    );
    await user.click(within(expDialog).getByRole("tab", { name: "Exact" }));
    await user.type(
      within(expDialog).getByLabelText(/exact value for You \(Aarav\)/i),
      "30",
    );
    await user.type(
      within(expDialog).getByLabelText(/exact value for Priya/i),
      "20",
    );
    await user.click(within(expDialog).getByRole("button", { name: "Save Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Friends tab should show separate +₹800.00 and -$30.00 pills on Priya's card
    await user.click(screen.getByRole("tab", { name: "Friends" }));
    const priyaCard = screen.getByRole("article", { name: "Priya" });
    expect(within(priyaCard).getByText("+₹800.00")).toBeInTheDocument();
    expect(within(priyaCard).getByText("-$30.00")).toBeInTheDocument();
  });

  it("Test 4: soft-deletes expense (reverts balance), shows v1..v3 history, and restores expense (v4)", async () => {
    const user = userEvent.setup();
    render(<App />);
    await completeOnboarding(user, { name: "Aarav" });

    const sidebar = screen.getByRole("complementary", {
      name: "Primary navigation",
    });
    await user.click(
      within(sidebar).getByRole("link", { name: "Friends & Groups" }),
    );

    await user.click(screen.getByRole("tab", { name: "Friends" }));
    const friendInspector = screen.getByRole("complementary", {
      name: "Friend inspector",
    });
    await user.type(
      within(friendInspector).getByLabelText(/Display Name/i),
      "Rohan",
    );
    await user.click(
      within(friendInspector).getByRole("button", { name: "Add Friend" }),
    );
    await screen.findByText("Rohan");

    // Add 1-to-1 expense: ₹500 split equally -> Rohan owes me +₹250.00
    await user.click(
      screen.getAllByRole("button", { name: "Add Expense" })[0]!,
    );
    let expDialog = await screen.findByRole("dialog");
    await user.type(within(expDialog).getByLabelText(/Description/i), "Lunch");
    await user.type(within(expDialog).getByLabelText(/Amount/i), "500");
    await user.click(within(expDialog).getByRole("button", { name: "Save Expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(
      within(screen.getByRole("article", { name: "Rohan" })).getByText(
        "+₹250.00",
      ),
    ).toBeInTheDocument();

    // Navigate to Expenses page, edit once (v2), then soft-delete (v3)
    await user.click(within(sidebar).getByRole("link", { name: "Expenses" }));
    await user.click(await screen.findByText("Lunch"));

    let drawer = await screen.findByRole("dialog", { name: /Lunch/i });
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));

    expDialog = await screen.findByRole("dialog", { name: /Edit Expense/i });
    const descInput = within(expDialog).getByLabelText(/Description/i);
    await user.clear(descInput);
    await user.type(descInput, "Team Lunch");
    await user.click(within(expDialog).getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /Edit Expense/i })).not.toBeInTheDocument(),
    );

    await user.click(await screen.findByText("Team Lunch"));
    drawer = await screen.findByRole("dialog", { name: /Team Lunch/i });
    await user.click(within(drawer).getByRole("button", { name: "Delete" }));
    await user.click(
      within(drawer).getByRole("button", { name: "Confirm Delete" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Team Lunch")).not.toBeInTheDocument();
    });

    // Verify Rohan's balance reverted to Settled
    await user.click(
      within(sidebar).getByRole("link", { name: "Friends & Groups" }),
    );
    await user.click(screen.getByRole("tab", { name: "Friends" }));
    expect(
      within(screen.getByRole("article", { name: "Rohan" })).getByText(
        "Settled",
      ),
    ).toBeInTheDocument();

    // Back to Expenses, enable Show deleted, open drawer -> v1..v3, then Restore -> v4
    await user.click(within(sidebar).getByRole("link", { name: "Expenses" }));
    await user.click(screen.getByRole("switch", { name: "Show deleted" }));
    await user.click(await screen.findByText("Team Lunch"));

    drawer = await screen.findByRole("dialog", { name: /Team Lunch/i });
    expect(within(drawer).getByText("v1 · Created")).toBeInTheDocument();
    expect(within(drawer).getByText("v2 · Edited")).toBeInTheDocument();
    expect(within(drawer).getByText("v3 · Deleted")).toBeInTheDocument();

    await user.click(
      within(drawer).getByRole("button", { name: "Restore Expense" }),
    );
    expect(await within(drawer).findByText("v4 · Restored")).toBeInTheDocument();

    // Balance restored on Friends tab
    await user.click(within(drawer).getByRole("button", { name: "Close detail drawer" }));
    await user.click(
      within(sidebar).getByRole("link", { name: "Friends & Groups" }),
    );
    await user.click(screen.getByRole("tab", { name: "Friends" }));
    expect(
      within(screen.getByRole("article", { name: "Rohan" })).getByText(
        "+₹250.00",
      ),
    ).toBeInTheDocument();
  });
});
