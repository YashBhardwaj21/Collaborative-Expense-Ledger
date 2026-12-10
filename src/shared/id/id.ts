import { v7 as uuidv7 } from "uuid";

/**
 * Generates a time-ordered UUIDv7 identifier.
 */
export function createId(): string {
  return uuidv7();
}
