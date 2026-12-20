export type ErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "FOLDER_NOT_FOUND"
  | "FOLDER_ALREADY_EXISTS"
  | "ITEM_NOT_FOUND"
  | "WORLD_NOT_FOUND"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 404 | 409 | 500,
    readonly code: ErrorCode,
    message: string
  ) {
    super(message);
  }
}
