import { Setting } from "../db/models/Settings.js";

export const DEFAULT_SYNC_URL = "http://localhost:3827";

export async function getSyncUrl(): Promise<string> {
  const setting = await Setting.findOne({ where: { name: "syncurl" } });
  return setting?.value ?? DEFAULT_SYNC_URL;
}
