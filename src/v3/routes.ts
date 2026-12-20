import { Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getAuthenticatedUser } from "../auth";
import { createDbWithRetry } from "../db-utils";
import {
  addFolderItem,
  createFolder,
  deleteFolderItem,
  findOwnedFolder,
  listFolderItems,
  listFolders,
  updateFolder,
  updateFolderItem
} from "../folders";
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
const itemNotFound = () => new ApiError(404, "ITEM_NOT_FOUND", "Item not found in folder");
const folderNameConflict = () =>
  new ApiError(409, "FOLDER_ALREADY_EXISTS", "A folder with the same name already exists");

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

function readWorldId(c: Context): string {
  const world_id = c.req.param("world_id");
  if (!isValidWorldId(world_id)) throw invalidRequest("world_id is invalid");
  return world_id;
}

function readIsPrivate(body: Record<string, unknown>): number | undefined {
  const { is_private } = body;
  if (is_private === undefined) return undefined;
  if (typeof is_private !== "boolean") throw invalidRequest("is_private must be a boolean");
  return is_private ? 1 : 0;
}

const toFolderResponse = (folder: any) => ({
  folder_id: formatFolderId(folder.id),
  folder_name: folder.folder_name,
  is_private: folder.is_private !== 0,
  comment: folder.comment
});

const toItemResponse = (item: any) => ({
  world_id: item.world_id,
  world_name: item.world_name,
  world_description: item.world_description,
  world_author_name: item.world_author_name,
  world_thumbnail_image_url: item.world_thumbnail_image_url,
  comment: item.comment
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
  const { folder_name } = body;
  const is_private = readIsPrivate(body) ?? 1; // 省略時は非公開
  const comment = readComment(body);

  if (typeof folder_name !== "string" || folder_name.trim() === "") {
    throw invalidRequest("folder_name is required");
  }

  const { folder, created } = await createFolder(openDb(c), userId, {
    folder_name: folder_name.trim(),
    is_private,
    comment
  });
  if (!created) throw folderNameConflict();

  return c.json(toFolderResponse(folder), 201);
});

// フォルダの更新（指定された項目だけを変更する）
v3Routes.put("/folders/:folder_id", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const body = await readJsonObject(c);
  const { folder_name } = body;
  const is_private = readIsPrivate(body);
  const comment = readComment(body);

  if (folder_name !== undefined && (typeof folder_name !== "string" || folder_name.trim() === "")) {
    throw invalidRequest("folder_name must be a non-empty string");
  }
  if (folder_name === undefined && is_private === undefined && comment === undefined) {
    throw invalidRequest("Specify at least one of folder_name, is_private, comment");
  }

  const db = openDb(c);
  const result = await updateFolder(db, userId, folder_id, {
    folder_name: folder_name?.trim(),
    is_private,
    comment
  });
  if (result === "folder_not_found") throw folderNotFound();
  if (result === "name_conflict") throw folderNameConflict();

  return c.json(toFolderResponse(await findOwnedFolder(db, userId, folder_id)));
});

// フォルダ内アイテムの取得
v3Routes.get("/folders/:folder_id/items", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const db = openDb(c);

  if (!await findOwnedFolder(db, userId, folder_id)) throw folderNotFound();

  const items = await listFolderItems(db, userId, folder_id);
  return c.json({ items: items.map(toItemResponse) });
});

// フォルダ内アイテムの登録。追加日時は現在の日時になる（登録済みの場合は何も変更せず200を返す）
v3Routes.post("/folders/:folder_id/items", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const body = await readJsonObject(c);
  const { world_id } = body;
  const comment = readComment(body);

  if (!isValidWorldId(world_id)) {
    throw invalidRequest("world_id is missing or invalid");
  }

  const result = await addFolderItem(openDb(c), c.executionCtx, userId, folder_id, {
    world_id,
    comment
  });

  if (result.status === "folder_not_found") throw folderNotFound();
  if (result.status === "world_not_found") {
    throw new ApiError(404, "WORLD_NOT_FOUND", "World not found or could not fetch world information");
  }

  const created = result.status === "created";
  return c.json({
    folder_id: formatFolderId(folder_id),
    world_id,
    created
  }, created ? 201 : 200);
});

// フォルダ内アイテムのコメントの更新
v3Routes.put("/folders/:folder_id/items/:world_id", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const world_id = readWorldId(c);
  const comment = readComment(await readJsonObject(c));
  if (comment === undefined) throw invalidRequest("comment is required");

  const db = openDb(c);
  if (!await findOwnedFolder(db, userId, folder_id)) throw folderNotFound();
  if (await updateFolderItem(db, userId, folder_id, world_id, { comment }) === null) throw itemNotFound();

  return c.json({ folder_id: formatFolderId(folder_id), world_id, comment });
});

// フォルダからアイテムを削除
v3Routes.delete("/folders/:folder_id/items/:world_id", async (c) => {
  const { userId } = getAuthenticatedUser(c);
  const folder_id = readFolderId(c);
  const world_id = readWorldId(c);

  const db = openDb(c);
  if (!await findOwnedFolder(db, userId, folder_id)) throw folderNotFound();
  if (!await deleteFolderItem(db, userId, folder_id, world_id)) throw itemNotFound();

  return c.body(null, 204);
});

v3Routes.all("*", () => {
  throw new ApiError(404, "NOT_FOUND", "Endpoint not found");
});

export { v3Routes };
