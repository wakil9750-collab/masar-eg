import { createFileRoute } from "@tanstack/react-router";

/**
 * Cron endpoint: sends the "trip_reminder" push for confirmed/driver_assigned
 * bookings starting within the next 2 hours (checked every 15 minutes).
 * Call from the hosting provider's scheduler using Authorization: Bearer $CRON_SECRET.
 */
export const Route = createFileRoute("/api/public/booking-reminders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const now = Date.now();
        const windowStart = new Date(now + 105 * 60_000).toISOString(); // 1h45m
        const windowEnd = new Date(now + 135 * 60_000).toISOString(); // 2h15m

        const { data: bookings, error } = await supabaseAdmin
          .from("bookings")
          .select("id, user_id, reference")
          .in("status", ["confirmed", "driver_assigned"])
          .gte("pickup_at", windowStart)
          .lte("pickup_at", windowEnd);
        if (error) return Response.json({ error: error.message }, { status: 500 });

        const { sendBookingNotification } = await import("@/lib/notifications.functions");
        let sent = 0;
        for (const b of bookings ?? []) {
          // Skip if a reminder was already logged for this booking.
          const { data: existing } = await supabaseAdmin
            .from("notification_log")
            .select("id")
            .eq("booking_id", b.id)
            .eq("event_key", "trip_reminder")
            .limit(1);
          if (existing?.length) continue;
          await sendBookingNotification({ userId: b.user_id, bookingId: b.id, reference: b.reference, eventKey: "trip_reminder" });
          sent++;
        }
        return Response.json({ ok: true, reminders: sent });
      },
    },
  },
});
