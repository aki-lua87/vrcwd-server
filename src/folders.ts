import { and, asc, eq, sql } from "drizzle-orm";
import { user_folder_items, user_folder_orders, user_folders, worlds_master } from "./schema";
import { WaitUntilContext, ensureWorldInfoUpdated } from "./worlds";

// v2とv3で共通のフォルダ操作。リクエスト検証とレスポンス形式は各バージョンのルート側で扱う

export async function findOwnedFolder(db: any, user_id: string, folder_id: number): Promise<any | null> {
  const rows = await db
    .select()
    .from(user_folders)
    .where(and(
      eq(user_folders.user_id, user_id),
      eq(user_folders.id, folder_id)
    ))
    .execute();
  return rows[0] ?? null;
}

async function findFolderByName(db: any, user_id: string, folder_name: string): Promise<any | null> {
  const rows = await db
    .select()
    .from(user_folders)
    .where(and(
      eq(user_folders.user_id, user_id),
      eq(user_folders.folder_name, folder_name)
    ))
    .execute();
  return rows[0] ?? null;
}

export async function listFolders(db: any, user_id: string): Promise<any[]> {
  return db
    .select({
      id: user_folders.id,
      folder_name: user_folders.folder_name,
      is_private: user_folders.is_private,
      comment: user_folders.comment,
      created_at: user_folders.created_at,
      updated_at: user_folders.updated_at
    })
    .from(user_folders)
    .leftJoin(user_folder_orders, and(
      eq(user_folders.id, user_folder_orders.folder_id),
      eq(user_folder_orders.user_id, user_id)
    ))
    .where(eq(user_folders.user_id, user_id))
    .orderBy(
      // display_orderがnullの場合は末尾に、それ以外は昇順
      sql`CASE WHEN ${user_folder_orders.display_order} IS NULL THEN 1 ELSE 0 END`,
      asc(user_folder_orders.display_order),
      asc(user_folders.created_at)
    )
    .execute();
}

// 同名のフォルダがある場合は作成せず、既存のフォルダを返す
export async function createFolder(
  db: any,
  user_id: string,
  input: { folder_name: string; is_private?: number; comment?: string | null }
): Promise<{ folder: any; created: boolean }> {
  const existing = await findFolderByName(db, user_id, input.folder_name);
  if (existing) return { folder: existing, created: false };

  // 同時リクエストで先に作成されていた場合は何も挿入されない
  const result = await db
    .insert(user_folders)
    .values({
      user_id: user_id,
      folder_name: input.folder_name,
      is_private: input.is_private ?? 1,
      comment: input.comment
    })
    .onConflictDoNothing()
    .execute();

  const folder = await findFolderByName(db, user_id, input.folder_name);
  if (!folder) throw new Error("Folder was not found after insert");
  return { folder, created: result.meta.changes > 0 };
}

// 指定された項目だけを更新する
export async function updateFolder(
  db: any,
  user_id: string,
  folder_id: number,
  input: { folder_name?: string; is_private?: number; comment?: string | null }
): Promise<"updated" | "folder_not_found" | "name_conflict"> {
  const folder = await findOwnedFolder(db, user_id, folder_id);
  if (!folder) return "folder_not_found";

  if (input.folder_name && input.folder_name !== folder.folder_name
    && await findFolderByName(db, user_id, input.folder_name)) {
    return "name_conflict";
  }

  const values: any = { updated_at: sql`(cast (unixepoch () as int))` };
  if (input.folder_name !== undefined) values.folder_name = input.folder_name;
  if (input.is_private !== undefined) values.is_private = input.is_private;
  if (input.comment !== undefined) values.comment = input.comment;

  await db
    .update(user_folders)
    .set(values)
    .where(and(
      eq(user_folders.user_id, user_id),
      eq(user_folders.id, folder_id)
    ))
    .execute();
  return "updated";
}

export async function listFolderItems(db: any, user_id: string, folder_id: number): Promise<any[]> {
  return db
    .select({
      id: user_folder_items.id,
      world_id: user_folder_items.world_id,
      world_name: worlds_master.world_name,
      world_description: worlds_master.world_description,
      world_author_name: worlds_master.world_author_name,
      world_thumbnail_image_url: worlds_master.world_thumbnail_image_url,
      comment: user_folder_items.comment,
      addition_at: user_folder_items.addition_at,
      created_at: user_folder_items.created_at,
      updated_at: user_folder_items.updated_at
    })
    .from(user_folder_items)
    .leftJoin(worlds_master, eq(user_folder_items.world_id, worlds_master.world_id))
    .where(and(
      eq(user_folder_items.user_id, user_id),
      eq(user_folder_items.folder_id, folder_id)
    ))
    .orderBy(user_folder_items.addition_at)
    .execute();
}

const itemCondition = (user_id: string, folder_id: number, world_id: string) =>
  and(
    eq(user_folder_items.user_id, user_id),
    eq(user_folder_items.folder_id, folder_id),
    eq(user_folder_items.world_id, world_id)
  );

async function findItem(db: any, user_id: string, folder_id: number, world_id: string): Promise<any | null> {
  const rows = await db
    .select()
    .from(user_folder_items)
    .where(itemCondition(user_id, folder_id, world_id))
    .execute();
  return rows[0] ?? null;
}

export type AddFolderItemResult =
  | { status: "created" | "already_exists"; item_id: number }
  | { status: "folder_not_found" }
  | { status: "world_not_found" };

export async function addFolderItem(
  db: any,
  executionCtx: WaitUntilContext,
  user_id: string,
  folder_id: number,
  input: { world_id: string; comment?: string | null; addition_at?: number }
): Promise<AddFolderItemResult> {
  if (!await findOwnedFolder(db, user_id, folder_id)) {
    return { status: "folder_not_found" };
  }

  const existing = await findItem(db, user_id, folder_id, input.world_id);
  if (existing) return { status: "already_exists", item_id: existing.id };

  // ワールド情報の存在確認と必要に応じた更新
  try {
    await ensureWorldInfoUpdated(db, input.world_id, executionCtx);
  } catch (error) {
    return { status: "world_not_found" };
  }

  const values: any = {
    user_id: user_id,
    folder_id: folder_id,
    world_id: input.world_id,
    comment: input.comment
  };
  if (input.addition_at !== undefined) {
    // UnixタイムスタンプをDateオブジェクトに変換
    values.addition_at = new Date(input.addition_at * 1000);
  }

  // 同時リクエストで先に登録されていた場合は何も挿入されない
  const result = await db
    .insert(user_folder_items)
    .values(values)
    .onConflictDoNothing()
    .execute();

  const item = await findItem(db, user_id, folder_id, input.world_id);
  if (!item) throw new Error("Item was not found after insert");
  return { status: result.meta.changes > 0 ? "created" : "already_exists", item_id: item.id };
}

// 更新したアイテムのIDを返す。フォルダにない場合はnull
export async function updateFolderItem(
  db: any,
  user_id: string,
  folder_id: number,
  world_id: string,
  input: { comment?: string | null }
): Promise<number | null> {
  const item = await findItem(db, user_id, folder_id, world_id);
  if (!item) return null;

  const values: any = { updated_at: sql`(cast (unixepoch () as int))` };
  if (input.comment !== undefined) values.comment = input.comment;

  await db
    .update(user_folder_items)
    .set(values)
    .where(itemCondition(user_id, folder_id, world_id))
    .execute();
  return item.id;
}

// フォルダにない場合はfalseを返す
export async function deleteFolderItem(
  db: any,
  user_id: string,
  folder_id: number,
  world_id: string
): Promise<boolean> {
  if (!await findItem(db, user_id, folder_id, world_id)) return false;

  await db
    .delete(user_folder_items)
    .where(itemCondition(user_id, folder_id, world_id))
    .execute();
  return true;
}
