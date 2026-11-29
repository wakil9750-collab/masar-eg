import { z } from "zod";
import { themeStyleSchema } from "./website-schema";

const themeManifestSchema = z.object({
  format: z.literal("masar-theme"),
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  settings: themeStyleSchema,
}).strict();

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

export function createThemePackage(manifest: z.infer<typeof themeManifestSchema>) {
  const name = new TextEncoder().encode("theme.json");
  const body = new TextEncoder().encode(JSON.stringify(themeManifestSchema.parse(manifest), null, 2));
  const crc = crc32(body);
  const local = new Uint8Array(30 + name.length + body.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(14, crc, true);
  lv.setUint32(18, body.length, true); lv.setUint32(22, body.length, true);
  lv.setUint16(26, name.length, true); local.set(name, 30); local.set(body, 30 + name.length);
  const central = new Uint8Array(46 + name.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
  cv.setUint32(16, crc, true); cv.setUint32(20, body.length, true); cv.setUint32(24, body.length, true);
  cv.setUint16(28, name.length, true); central.set(name, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true); ev.setUint32(16, local.length, true);
  return new Blob([local, central, end], { type: "application/zip" });
}

/** Read one small, declarative theme manifest from a ZIP without executing its contents. */
export async function readThemePackage(file: File) {
  if (file.size > 2 * 1024 * 1024) throw new Error("THEME_TOO_LARGE");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 65_557);
  let end = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("THEME_INVALID_ZIP");
  const entries = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();

  for (let i = 0; i < entries; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("THEME_INVALID_ZIP");
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name !== "theme.json") continue;
    if ((flags & 1) !== 0 || uncompressedSize > 32 * 1024) throw new Error("THEME_INVALID_MANIFEST");
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("THEME_INVALID_ZIP");
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(start, start + compressedSize);
    let payload: Uint8Array;
    if (method === 0) payload = compressed;
    else if (method === 8) {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      payload = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error("THEME_COMPRESSION_UNSUPPORTED");
    if (payload.byteLength !== uncompressedSize) throw new Error("THEME_INVALID_MANIFEST");
    return themeManifestSchema.parse(JSON.parse(decoder.decode(payload)));
  }
  throw new Error("THEME_MANIFEST_MISSING");
}
