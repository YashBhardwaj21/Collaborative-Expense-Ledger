export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;

export function serializeBackup(backup: unknown): string {
  const indented = JSON.stringify(backup, null, 2);
  if (new Blob([indented]).size <= MAX_BACKUP_FILE_BYTES) {
    return indented;
  }
  const compact = JSON.stringify(backup);
  if (new Blob([compact]).size <= MAX_BACKUP_FILE_BYTES) {
    return compact;
  }
  throw new Error("Backup exceeds the 25 MB file size limit.");
}
