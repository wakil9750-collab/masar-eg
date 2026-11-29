// Run after `vite build`. Fails if the client bundle was built without the Supabase public env,
// which makes every page crash in the browser ("Something went wrong") even though SSR returns 200.
import { readdirSync, readFileSync } from "node:fs";
const dir = "dist/client/assets";
const all = readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
if (!all.includes("nlkvqwurarbjpkedhqpb.supabase.co") || !/sb_publishable_[A-Za-z0-9_-]{10,}/.test(all)) {
  console.error("BUILD CHECK FAILED: Supabase VITE_ env missing from client bundle. Create .env from .env.example first.");
  process.exit(1);
}
console.log("build check ok");
