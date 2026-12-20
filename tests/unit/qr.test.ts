import { describe, expect, it } from "vitest";
import { generateUpiQrDataUrl } from "../../src/modules/settlements/qr";
import { buildUpiPayUri } from "../../src/modules/settlements/upi";

describe("generateUpiQrDataUrl", () => {
  it("generates a PNG data URL for a valid UPI redirect URI", async () => {
    const uri = buildUpiPayUri({
      payeeVpa: "priya@okicici",
      payeeName: "Priya Sharma",
      amountMinor: 120000,
      currency: "INR",
      note: "Goa Road Trip",
    });

    const dataUrl = await generateUpiQrDataUrl(uri);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(dataUrl.length).toBeGreaterThan("data:image/png;base64,".length);
  });

  it("rejects empty or blank URI strings", async () => {
    await expect(generateUpiQrDataUrl("")).rejects.toThrow();
    await expect(generateUpiQrDataUrl("   ")).rejects.toThrow();
  });
});
