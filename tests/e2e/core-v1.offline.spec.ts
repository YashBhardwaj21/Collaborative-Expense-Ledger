import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function completeOnboarding(page: Page, displayName = "Aarav Patel") {
  const dialog = page.getByRole("dialog", { name: "Set up your local profile" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Display Name *").fill(displayName);
  await dialog.getByRole("button", { name: "Start Using Untangle" }).click();
  await expect(dialog).toBeHidden();
}

async function addFriend(page: Page, name: string, upiVpa?: string) {
  await page.getByRole("link", { name: "Friends & Groups" }).click();
  await page.getByRole("tab", { name: "Friends" }).click();
  await page.getByLabel("Display Name *").fill(name);
  if (upiVpa) {
    await page.getByLabel("Optional UPI ID").fill(upiVpa);
  }
  await page
    .getByRole("tabpanel", { name: "Friends" })
    .getByRole("button", { name: "Add Friend" })
    .click();
  await expect(page.getByRole("article", { name })).toBeVisible();
}

async function createGroup(page: Page, groupName: string, friendName: string) {
  await page.getByRole("tab", { name: "Groups" }).click();
  await page.getByRole("button", { name: "New Group" }).click();
  const dialog = page.getByRole("dialog", { name: "New Group" });
  await dialog.getByLabel("Group Name *").fill(groupName);
  await dialog.getByRole("checkbox", { name: friendName }).check();
  await dialog.getByRole("button", { name: "Create Group" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: groupName })).toBeVisible();
}

test.describe("Untangle Core v1.0 Offline PWA E2E", () => {
  test("1. End-to-End Core Loop & Reload Persistence", async ({ page }) => {
    await page.goto("/");
    await completeOnboarding(page, "Aarav Patel");

    await addFriend(page, "Priya Sharma", "priya@okicici");
    await createGroup(page, "Goa Trip", "Priya Sharma");

    // Add multi-payer expense: total 1000.00, Aarav pays 600.00, Priya pays 400.00 -> Priya owes 100.00
    await page.getByRole("button", { name: "Add Expense" }).first().click();
    const expenseDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expenseDialog.getByLabel("Description *").fill("Beach Shack Dinner");
    await expenseDialog.getByLabel("Amount *").fill("1000.00");
    await expenseDialog.getByRole("switch", { name: "Multiple payers" }).click();

    await expenseDialog
      .getByLabel("Amount paid by You (Aarav Patel)")
      .fill("600.00");
    await expenseDialog
      .getByLabel("Amount paid by Priya Sharma")
      .fill("400.00");
    await expenseDialog.getByRole("button", { name: "Save Expense" }).click();
    await expect(expenseDialog).toBeHidden();

    // Verify Dashboard KPIs
    await page.getByRole("link", { name: "Dashboard" }).click();
    const balanceSummary = page.getByRole("region", { name: "Balance summary" });
    await expect(balanceSummary.getByText("+₹100.00").first()).toBeVisible();
    await expect(page.getByText("Goa Trip").first()).toBeVisible();

    // Reload page and confirm IndexedDB persistence
    await page.reload();
    await expect(
      page.getByRole("region", { name: "Balance summary" }).getByText("+₹100.00").first(),
    ).toBeVisible();
    await expect(page.getByText("Goa Trip").first()).toBeVisible();
  });

  test("2. True Offline Airplane-Mode Workflow via Workbox Service Worker", async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await completeOnboarding(page, "Aarav Patel");
    await addFriend(page, "Priya Sharma", "priya@okicici");
    await createGroup(page, "Goa Trip", "Priya Sharma");

    // Wait for Workbox Service Worker registration
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Switch browser offline and reload
    await context.setOffline(true);
    await page.reload();

    await expect(page.getByText("Offline Mode").first()).toBeVisible();

    // Add a new expense offline: 600.00 paid by You, equal split -> Priya owes 300.00
    await page.getByRole("button", { name: "Add Expense" }).first().click();
    const expenseDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expenseDialog.getByLabel("Description *").fill("Cab Ride");
    await expenseDialog.getByLabel("Amount *").fill("600.00");
    await expenseDialog.getByRole("button", { name: "Save Expense" }).click();
    await expect(expenseDialog).toBeHidden();

    // Record partial settlement on #settlements
    await page.getByRole("link", { name: "Settlements" }).click();
    await page.getByRole("button", { name: "Record Received" }).click();
    const settleDialog = page.getByRole("dialog", {
      name: "Record Received from Priya Sharma",
    });
    const amountInput = settleDialog.getByLabel("Amount *");
    await amountInput.fill("100.00");
    await settleDialog
      .getByRole("button", { name: "Record ₹100.00 Received" })
      .click();
    await expect(settleDialog).toBeHidden();

    await expect(page.getByText("+₹200.00")).toBeVisible();

    // Also navigate to lazy #settings route for the first time while offline
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(
      page.getByRole("region", { name: "Backup & Data Portability" }),
    ).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("3. JSON Backup Export & Restore Round-Trip", async ({ page }) => {
    await page.goto("/");
    await completeOnboarding(page, "Aarav Patel");
    await addFriend(page, "Priya Sharma", "priya@okicici");
    await createGroup(page, "Goa Trip", "Priya Sharma");

    await page.getByRole("button", { name: "Add Expense" }).first().click();
    const expenseDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expenseDialog.getByLabel("Description *").fill("Hotel Stay");
    await expenseDialog.getByLabel("Amount *").fill("1000.00");
    await expenseDialog.getByRole("button", { name: "Save Expense" }).click();
    await expect(expenseDialog).toBeHidden();

    // Export JSON Backup
    await page.getByRole("link", { name: "Settings" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON Backup" }).click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    const jsonText = await readFile(downloadPath!, "utf8");
    const parsed = JSON.parse(jsonText) as {
      format: string;
      schemaVersion: number;
    };
    expect(parsed.format).toBe("untangle-backup");
    expect(parsed.schemaVersion).toBe(1);

    // Wipe IndexedDB and reload
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase("SplitLocalCoreDB");
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve();
      });
    });
    await page.reload();

    // Fresh DB prompts onboarding again
    await completeOnboarding(page, "Temp User");
    await page.getByRole("link", { name: "Settings" }).click();

    const fileInput = page.locator(
      'section[aria-label="Backup & Data Portability"] input[type="file"]',
    );
    await fileInput.setInputFiles(downloadPath!);

    await page.getByRole("button", { name: "Replace Entire Vault" }).click();
    await page.getByRole("button", { name: "Confirm Replace" }).click();
    await expect(page.getByText(/Imported: \d+ added,/)).toBeVisible();

    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(
      page.getByRole("region", { name: "Balance summary" }).getByText("+₹500.00").first(),
    ).toBeVisible();
  });

  test("4. Mobile Viewport (390x844) & Touch-Target Gate", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await completeOnboarding(page, "Aarav Patel");

    const routes = [
      "#dashboard",
      "#friends-groups",
      "#expenses",
      "#settlements",
      "#settings",
    ];

    for (const hash of routes) {
      await page.goto(`/${hash}`);
      await expect(page.locator(".mobile-bottom-nav")).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

      const navBoxes = await page
        .locator(".mobile-nav-tab")
        .evaluateAll((els) =>
          els.map((el) => {
            const rect = el.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          }),
        );
      expect(navBoxes).toHaveLength(5);
      for (const box of navBoxes) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      if (hash !== "#settings") {
        const mobileCta = page.locator(".mobile-cta");
        await expect(mobileCta).toBeVisible();
        const ctaBox = await mobileCta.boundingBox();
        expect(ctaBox).not.toBeNull();
        expect(ctaBox!.height).toBeGreaterThanOrEqual(44);
      }
    }
  });
});
