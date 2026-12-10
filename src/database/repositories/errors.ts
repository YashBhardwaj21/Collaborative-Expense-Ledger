export type RepositoryErrorCode =
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "REFERENCED_ENTITY"
  | "CONFLICT";

export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;

  constructor(code: RepositoryErrorCode, message: string) {
    super(message);
    this.name = "RepositoryError";
    this.code = code;
  }
}
