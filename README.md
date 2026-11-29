# MASAR (masar-eg)

Chauffeur booking site. TanStack Start + React, Supabase backend, deployed as a Cloudflare Worker.

Source was recovered from the deployed Worker's source maps (Lovable no longer accessible), then rebuilt. Missing from recovery: the original styles.css source (src/styles.css is the compiled CSS, so new Tailwind classes do not apply, use inline styles), Supabase generated types (stubbed), favicon.

## Build and deploy
    cp .env.example .env   # fill in the Supabase values
    npm install
    npx vite build
    npx wrangler deploy --keep-vars   # keeps the Worker's Supabase vars and secrets

Pinned: @tanstack/react-start 1.169.7 with start-client-core 1.170.35 (newer core drops inputValidator).

## Build rule (learned the hard way)
`.env` with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY MUST exist in `.env` when running `vite build`. Without them the client bundle has no Supabase config, SSR still returns 200, but every page crashes in the browser with "Something went wrong". Versions 9c87442b and 3a223ca1 were built that way and were broken. Always run `node check-build.mjs` after the build, and render pages in a real browser before deploying.

## Server env rule (same lesson, server side)
The Worker also needs plain vars SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY at runtime (auth middleware, server Supabase client). They live in wrangler.jsonc `vars` so every deploy carries them; a deploy from the dashboard or without them drops them and every authenticated server function fails (admin shows "حدث خطأ"). Secrets (SUPABASE_SERVICE_ROLE_KEY and any future OPENAI/KASHIER/TOMTOM keys) stay Worker secrets via `wrangler secret put`, never in the repo; deploy with `--keep-vars` to keep them.
