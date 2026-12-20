import { Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getAuthenticatedUser } from "../auth";
import { createDbWithRetry } from "../db-utils";
import { addFolderItem, createFolder, findOwnedFolder, listFolderItems, listFolders } from "../folders";
import { user_folder_items, user_folder_orders, user_folders, worlds_master } from "../schema";
import { formatFolderId, parseFolderId } from "../utils";
import { isValidWorldId } from "../worlds";
import { apiKeyOrFirebaseAuth } from "./auth";
import { ApiError } from "./errors";

type Bindings = {
  DB: D1Database;
};

const v3Routes = new Hono<{ Bindings: Bindings }>();

const invalidRequest = (message: string) => new ApiError(400, "INVALID_REQUEST", message);
const folderNotFound = () => new ApiError(404, "FOLDER_NOT_FOUND", "Folder not found");

const openDb = (c: Context) =>
  createDbWithRetry(c.env.DB, { user_folders, user_folder_items, user_folder_orders, worlds_master });

async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalidRequest("Request body must be a JSON object");
  }
  return body;
}

function readComment(body: Record<string, unknown>): string | null | undefined {
  const { comment } = body;
  if (comment !== undefined && comment !== null && typeof comment !== "string") {
    throw invalidRequest("comment must be a string");
  }
  return comment;
}

function readFolderId(c: Context): number {
  const folder_id = parseFolderId(c.req.param("folder_id") ?? "");
  if (folder_id === null) throw invalidRequest("folder_id must be an 8-digit number");
  return folder_id;
}

const toFolderResponse = (folder: any) => ({
  folder_id: formatFolderId(folder.id),
  folder_name: folder.folder_name,
  is_private: folder.is_private !== 0,
  comment: folder.comment,
  created_at: folder.created_at,
  updated_at: folder.updated_at
});

v3Routes.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status);
  }
  // firebaseAuthが投げる認証エラー
  if (error instanceof HTTPException && error.status === 401) {
    return c.json({ error: { code: "UNAUTHORIZED", message: error.message } }, 401);
  }
  console.error(`[v3] ${c.req.method} ${c.req.path} failed:`, error);
  return c.json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } }, 500);
});

v3Routes.use("*", apiKeyOrFirebaseAuth());

// フォルダ一覧の取得
v3Routes.get("/folders", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folders = await listFolders(openDb(c), userId);
  return c.json({ folders: folders.map(toFolderResponse) });
});

// フォルダの追加
v3Routes.post("/folders", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const body = await readJsonObject(c);
  const { folder_name, is_private } = body;
  const comment = readComment(body);

  if (typeof folder_name !== "string" || folder_name.trim() === "") {
    throw invalidRequest("folder_name is required");
  }
  if (is_private !== undefined && typeof is_private !== "boolean") {
    throw invalidRequest("is_private must be a boolean");
  }

  const { folder, created } = await createFolder(openDb(c), userId, {
    folder_name: folder_name.trim(),
    is_private: is_private === false ? 0 : 1, // 省略時は非公開
    comment
  });
  if (!created) {
    throw new ApiError(409, "FOLDER_ALREADY_EXISTS", "A folder with the same name already exists");
  }

  return c.json(toFolderResponse(folder), 201);
});

// フォルダ内アイテムの取得
v3Routes.get("/folders/:folder_id/items", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const db = openDb(c);

  if (!await findOwnedFolder(db, userId, folder_id)) throw folderNotFound();

  return c.json({ items: await listFolderItems(db, userId, folder_id) });
});

// フォルダ内アイテムの登録（登録済みの場合は200で既存のIDを返す）
v3Routes.post("/folders/:folder_id/items", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const body = await readJsonObject(c);
  const { world_id, addition_at } = body;
  const comment = readComment(body);

  if (!isValidWorldId(world_id)) {
    throw invalidRequest("world_id is missing or invalid");
  }
  if (addition_at !== undefined && (!Number.isInteger(addition_at) || (addition_at as number) < 0)) {
    throw invalidRequest("addition_at must be a Unix timestamp in seconds");
  }

  const result = await addFolderItem(openDb(c), c.executionCtx, userId, folder_id, {
    world_id,
    comment,
    addition_at: addition_at as number | undefined
  });

  if (result.status === "folder_not_found") throw folderNotFound();
  if (result.status === "world_not_found") {
    throw new ApiError(404, "WORLD_NOT_FOUND", "World not found or could not fetch world information");
  }

  const created = result.status === "created";
  return c.json({
    item_id: result.item_id,
    folder_id: formatFolderId(folder_id),
    world_id,
    created
  }, created ? 201 : 200);
});

v3Routes.all("*", () => {
  throw new ApiError(404, "NOT_FOUND", "Endpoint not found");
});

export { v3Routes };
