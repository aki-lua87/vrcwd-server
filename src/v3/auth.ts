import { and, eq } from "drizzle-orm";
import { MiddlewareHandler } from "hono";
import { firebaseAuth } from "../auth";
import { createDbWithRetry } from "../db-utils";
import { api_keys } from "../schema";
import { ApiError } from "./errors";

// APIキーは32バイトの乱数を16進数にしたもの（POST /v2/auth/api-keys で発行）
const API_KEY_PATTERN = /^[0-9a-f]{64}$/;
const JWT_PATTERN = /^[^.]+\.[^.]+\.[^.]+$/;

// Authorization: Bearer で、APIキーとFirebaseのIDトークンのどちらも受け付ける
export const apiKeyOrFirebaseAuth = (): MiddlewareHandler => {
  const verifyFirebase = firebaseAuth();

  return async (c, next) => {
    const token = c.req.header("Authorization")?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Authorization: Bearer <API key> header is required");
    }

    if (API_KEY_PATTERN.test(token)) {
      const db = createDbWithRetry(c.env.DB, { api_keys });
      const rows = await db
        .select({ user_id: api_keys.user_id })
        .from(api_keys)
        .where(and(
          eq(api_keys.api_key, token),
          eq(api_keys.is_active, 1)
        ))
        .execute();

      if (rows.length === 0) {
        throw new ApiError(401, "UNAUTHORIZED", "Invalid API key");
      }

      c.set("user", { userId: rows[0].user_id });
      return next();
    }

    if (JWT_PATTERN.test(token)) {
      return verifyFirebase(c, next);
    }

    throw new ApiError(401, "UNAUTHORIZED", "Invalid credentials");
  };
};
