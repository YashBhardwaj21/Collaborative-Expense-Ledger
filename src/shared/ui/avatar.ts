const AVATAR_PALETTES: ReadonlyArray<{ bg: string; fg: string }> = [
  { bg: "#F8DCE0", fg: "#9F2B3B" },
  { bg: "#DCF3EA", fg: "#0D7A48" },
  { bg: "#EAE6FA", fg: "#5B439E" },
  { bg: "#F9ECD4", fg: "#9A5B13" },
  { bg: "#E0EFFB", fg: "#1E5F9E" },
];

export function getInitials(name: string, fallback = "ME"): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return fallback;
  }
  const first = Array.from(parts[0] ?? "")[0] ?? "";
  const second = parts.length > 1 ? (Array.from(parts[parts.length - 1] ?? "")[0] ?? "") : "";
  return `${first}${second}`.toUpperCase();
}

export function getAvatarPalette(seed: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length] ?? AVATAR_PALETTES[0]!;
}
