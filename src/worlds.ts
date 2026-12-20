import { eq, sql } from "drizzle-orm";
import { worlds_master } from "./schema";
import { decodeHtmlEntities } from "./utils";

export interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

export function isValidWorldId(worldId: unknown): worldId is string {
  return typeof worldId === "string" && /^[A-Za-z0-9_-]+$/.test(worldId);
}

export async function fetchVRChatWorldInfo(worldId: string): Promise<{
  world_name: string;
  world_description: string;
  world_author_name: string;
  world_thumbnail_image_url: string;
} | null> {
  // 取得先URLのパスに埋め込むため、パスを書き換えられる文字を含むIDは拒否する
  if (!isValidWorldId(worldId)) {
    console.error("Invalid world_id format");
    return null;
  }

  try {
    const response = await fetch(`https://vrchat.com/home/world/${worldId}/info`, {
      headers: {
        'User-Agent': 'Client'
      }
    });

    if (!response.ok) {
      console.error(`Failed to fetch world info for ${worldId}: ${response.status} ${response.statusText}`);
      return null;
    }

    const html = await response.text();

    const worldNameMatch = html.match(/<meta name="twitter:title" content="([^"]+) by ([^"]+)"/);
    const descriptionMatch = html.match(/<meta name="twitter:description" content="([^"]+)"/);
    const imageMatch = html.match(/<meta name="twitter:image"\s+content="([^"]+)"/);

    if (!worldNameMatch || !imageMatch) {
      console.error("Failed to parse world information from HTML");
      return null;
    }

    const worldDescription = descriptionMatch ? descriptionMatch[1] : '';

    return {
      world_name: decodeHtmlEntities(worldNameMatch[1]),
      world_description: decodeHtmlEntities(worldDescription),
      world_author_name: decodeHtmlEntities(worldNameMatch[2]),
      world_thumbnail_image_url: imageMatch[1]
    };
  } catch (error) {
    return null;
  }
}

// 既存のワールド情報をVRChatから取得し直して更新する関数
async function refreshWorldInfo(db: any, world_id: string): Promise<void> {
  try {
    const worldInfo = await fetchVRChatWorldInfo(world_id);

    if (!worldInfo) {
      console.warn(`Failed to fetch updated world info for ${world_id}, skipping update`);
      return;
    }

    await db
      .update(worlds_master)
      .set({
        world_name: worldInfo.world_name,
        world_description: worldInfo.world_description,
        world_author_name: worldInfo.world_author_name,
        world_thumbnail_image_url: worldInfo.world_thumbnail_image_url,
        updated_at: sql`(cast (unixepoch () as int))`
      })
      .where(eq(worlds_master.world_id, world_id))
      .execute();

    console.log(`Successfully updated world info for ${world_id}`);
  } catch (error) {
    console.error(`Error in refreshWorldInfo for ${world_id}:`, error);
  }
}

// ワールド情報がなければ作成し、30日以上古ければレスポンスを待たせずに更新する関数
export async function ensureWorldInfoUpdated(
  db: any,
  world_id: string,
  executionCtx: WaitUntilContext
): Promise<void> {
  try {
    const THIRTY_DAYS_IN_MS = 30 * 24 * 60 * 60 * 1000;

    const existingWorld = await db
      .select()
      .from(worlds_master)
      .where(eq(worlds_master.world_id, world_id))
      .execute();

    if (existingWorld.length > 0) {
      const world = existingWorld[0];
      // updated_atがnullの場合はcreated_atを使用（どちらもDrizzleがDateに変換済み）
      const updatedAt: Date | null = world.updated_at || world.created_at;

      if (!updatedAt || Date.now() - updatedAt.getTime() >= THIRTY_DAYS_IN_MS) {
        executionCtx.waitUntil(refreshWorldInfo(db, world_id));
      }
    } else {
      // ワールドが存在しない場合は新規作成
      const worldInfo = await fetchVRChatWorldInfo(world_id);

      if (worldInfo) {
        await db
          .insert(worlds_master)
          .values({
            world_id: world_id,
            world_name: worldInfo.world_name,
            world_description: worldInfo.world_description,
            world_author_name: worldInfo.world_author_name,
            world_thumbnail_image_url: worldInfo.world_thumbnail_image_url
          })
          .execute();

        console.log(`Successfully created new world info for ${world_id}`);
      } else {
        throw new Error(`Could not fetch world information for ${world_id}`);
      }
    }
  } catch (error) {
    console.error(`Error in ensureWorldInfoUpdated for ${world_id}:`, error);
    throw error;
  }
}
