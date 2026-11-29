import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";

export const myBookingsQuery = queryOptions({
  queryKey: ["my-bookings"],
  queryFn: async () => {
    const session = await supabase.auth.getUser();
    if (session.error || !session.data.user) throw new Error("UNAUTHORIZED");
    const cols = "id, reference, service, status, pickup_address, dropoff_address, pickup_at, passengers, quoted_price, actual_start_at, actual_end_at, hours, flight_number, fare_mode, meter_base_snapshot, km_rate_snapshot, gps_distance_km, gps_review_required, customer_confirmed_start_at, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, vehicle_category_id, pricing_snapshot";
    const run = (c: string) => supabase.from("bookings").select(c).eq("user_id", session.data.user.id).order("pickup_at", { ascending: false });
    let res = await run(cols + ", execution_stage");
    if (res.error) res = await run(cols);
    if (res.error) throw res.error;
    const data = res.data as any[];
    const assignment = await supabase.rpc("booking_assignment_details");
    if (assignment.error) throw assignment.error;
    const details = z.array(z.object({ bookingId: z.string(), driverName: z.string(), driverPhone: z.string().nullable(), plate: z.string(), make: z.string(), model: z.string(), color: z.string().nullable() })).parse(assignment.data);
    return data.map((b) => ({ ...b, assignment: details.find((d) => d.bookingId === b.id) ?? null }));
  },
});
export type MyBooking = Awaited<ReturnType<NonNullable<typeof myBookingsQuery.queryFn>>>[number];
