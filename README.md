# MASAR (masar-eg)

Chauffeur booking site. TanStack Start + React, Supabase backend, deployed as a Cloudflare Worker.

Source was recovered from the deployed Worker's source maps (Lovable no longer accessible), then rebuilt. Missing from recovery: the original styles.css source (src/styles.css is the compiled CSS, so new Tailwind classes do not apply, use inline styles), Supabase generated types (stubbed), favicon.

## Build and deploy
    cp .env.example .env   # fill in the Supabase values
    npm install
    npx vite build
    npx wrangler deploy --keep-vars   # keeps the Worker's Supabase vars and secrets

Pinned: @tanstack/react-start 1.169.7 with start-client-core 1.170.35 (newer core drops inputValidator).
