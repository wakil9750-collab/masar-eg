import { queryOptions } from "@tanstack/react-query";
import { publicWebsite } from "./website.functions";
import { defaultWebsite, websiteSchema, type WebsiteSettings } from "./website-schema";

// Public presentation settings are optional. Never substitute defaults for
// protected account, booking, financial or administrative reads.
export async function loadPublicWebsite(read: () => Promise<unknown>, previous?: WebsiteSettings): Promise<WebsiteSettings> {
  try {
    const parsed = websiteSchema.safeParse(await read());
    if (parsed.success) return parsed.data;
  } catch {
    // Includes a failed browser RPC before the server handler is reached.
  }
  return previous ?? defaultWebsite();
}

export const publicWebsiteQuery = queryOptions({
  queryKey: ["public-website"],
  queryFn: () => loadPublicWebsite(() => publicWebsite()),
  staleTime: 30_000,
});