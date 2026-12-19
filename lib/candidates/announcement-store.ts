import "server-only";
import { readCollection, changeCollection } from "@/lib/participation/storage";
import type { Announcement } from "./announcements";

const empty = (): Announcement[] => [];
export const readAnnouncements = () => readCollection("announcements", empty);
export const changeAnnouncements = <T,>(update: (rows: Announcement[]) => T) =>
  changeCollection("announcements", empty, update);
