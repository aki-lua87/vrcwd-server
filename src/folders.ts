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

  const findItem = async () => {
    const rows = await db
      .select()
      .from(user_folder_items)
      .where(and(
        eq(user_folder_items.user_id, user_id),
        eq(user_folder_items.folder_id, folder_id),
        eq(user_folder_items.world_id, input.world_id)
      ))
      .execute();
    return rows[0] ?? null;
  };

  const existing = await findItem();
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

  const item = await findItem();
  if (!item) throw new Error("Item was not found after insert");
  return { status: result.meta.changes > 0 ? "created" : "already_exists", item_id: item.id };
}
