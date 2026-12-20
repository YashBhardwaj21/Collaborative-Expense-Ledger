import QRCode from "qrcode";

/**
 * Generates a client-side PNG data URL for a UPI redirect URI.
 */
export async function generateUpiQrDataUrl(upiUri: string): Promise<string> {
  if (upiUri.trim().length === 0) {
    throw new Error("UPI URI cannot be empty");
  }
  return QRCode.toDataURL(upiUri, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#18181B",
      light: "#FFFFFF",
    },
  });
}
