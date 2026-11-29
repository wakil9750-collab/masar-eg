import { z } from "zod";
import { SERVICES } from "./booking-rules";
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const imageUrl = z.string().url().refine((v) => v.startsWith("https://")).or(z.literal(""));
export const websiteSchema = z.object({
  navy: colour.default("#0F172A"), gold: colour.default("#D4AF37"), background: colour.default("#FAF8F5"), text: colour.default("#1F2937"),
  font: z.enum(["IBM Plex Sans Arabic", "Reem Kufi"]).default("IBM Plex Sans Arabic"), fontSize: z.number().min(14).max(20).default(16), radius: z.number().min(0).max(16).default(8),
  heroUrl: imageUrl.default(""), logoUrl: imageUrl.default(""), contactPhone: z.string().max(30).default(""), contactEmail: z.string().email().or(z.literal("")).default(""),
  sections: z.array(z.enum(["search", "services"])).length(2).refine((v) => new Set(v).size === 2).default(["search", "services"]),
  showServices: z.boolean().default(true), serviceOrder: z.array(z.enum(SERVICES)).length(7).refine((v) => new Set(v).size === 7).default([...SERVICES]),
  copy: z.record(z.string(), z.object({ ar: z.string().max(2000), en: z.string().max(2000) })).default({}),
});
export const themeStyleSchema = websiteSchema.pick({ navy: true, gold: true, background: true, text: true, font: true, fontSize: true, radius: true }).partial().strict();
export type WebsiteSettings = z.infer<typeof websiteSchema>;
export function defaultWebsite() { return websiteSchema.parse({}); }
