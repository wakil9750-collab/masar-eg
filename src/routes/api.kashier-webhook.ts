import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const eventSchema = z.object({ event: z.string().min(1), data: z.record(z.string(), z.unknown()) });

function rfc3986(value: unknown) {
  return encodeURIComponent(value == null ? "" : String(value)).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function verifySignature(data: Record<string, unknown>, received: string, key: string) {
  const keys = data["signatureKeys"];
  if (!Array.isArray(keys) || !keys.length || !keys.every((item) => typeof item === "string" && Object.hasOwn(data, item))) return false;
  const payload = (keys as string[]).slice().sort().map((name) => `${name}=${rfc3986(data[name])}`).join("&");
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload)));
  const expected = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (expected.length !== received.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ received.toLowerCase().charCodeAt(i);
  return difference === 0;
}

export const Route = createFileRoute("/api/kashier-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const paymentApiKey = process.env["KASHIER_PAYMENT_API_KEY"]?.trim();
        if (!paymentApiKey) return new Response("Unavailable", { status: 503 });
        const body = await request.text();
        if (new TextEncoder().encode(body).byteLength > 65536) return new Response("Payload too large", { status: 413 });
        let json: unknown = null;
        try { json = JSON.parse(body); } catch { /* invalid JSON is rejected below */ }
        const parsed = eventSchema.safeParse(json);
        if (!parsed.success) return new Response("Invalid event", { status: 400 });
        const received = request.headers.get("x-kashier-signature") ?? "";
        if (!await verifySignature(parsed.data.data, received, paymentApiKey)) return new Response("Invalid signature", { status: 401 });

        const event = parsed.data;
        const data = event.data;
        if (event.event !== "pay" || data["status"] !== "SUCCESS") return new Response(null, { status: 200 });
        const merchantId = process.env["KASHIER_MERCHANT_ID"]?.trim();
        const order = typeof data["merchantOrderId"] === "string" ? data["merchantOrderId"] : "";
        const transaction = typeof data["transactionId"] === "string" ? data["transactionId"] : "";
        const amount = typeof data["amount"] === "number" ? data["amount"] : Number(data["amount"]);
        if (!merchantId || (data["merchantId"] != null && data["merchantId"] !== merchantId) || data["currency"] !== "EGP" || data["method"] !== "card" || !order || !transaction || !Number.isFinite(amount) || amount <= 0) {
          return new Response("Invalid payment data", { status: 400 });
        }

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await supabaseAdmin.rpc("apply_kashier_card_payment", { p_order: order, p_transaction: transaction, p_amount: amount });
          if (error) {
            console.error("Kashier payment reconciliation failed", error.code ?? "unknown");
            return new Response("Retry later", { status: 500 });
          }
          return new Response(null, { status: 200 });
        } catch (error) {
          console.error("Kashier webhook processing failed", error);
          return new Response("Retry later", { status: 500 });
        }
      },
    },
  },
});
