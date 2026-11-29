import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { calculateCostModel, costDefaults, costInputsSchema, type CostInputs } from "./cost-model";
import { analyzeTrips, type AnalysisSummary, type TripInput } from "./trip-analysis";

type AdminCtx = { supabase: SupabaseClient<Database>; userId: string };

async function assertAdmin(context: AdminCtx) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("FORBIDDEN");
}

// Loads completed trips with their revenue evidence and the admin cost model,
// then computes estimated cost vs revenue per trip.
async function loadTripAnalysis(): Promise<AnalysisSummary & { modelName: string | null }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const [bookings, invoices, models] = await Promise.all([
    supabaseAdmin
      .from("bookings")
      .select("id, reference, service, quoted_price, fare_mode, km_rate_snapshot, gps_distance_km, approved_distance_km, hours, actual_start_at, actual_end_at, pickup_at, fleet_vehicle_id")
      .eq("status", "completed")
      .order("pickup_at", { ascending: false })
      .limit(200),
    supabaseAdmin.from("invoices").select("booking_id, total"),
    supabaseAdmin.from("vehicle_cost_models").select("vehicle_id, name, inputs"),
  ]);
  if (bookings.error || invoices.error || models.error) throw new Error("LOAD_FAILED");

  const invoiceByBooking = new Map((invoices.data ?? []).map((i) => [i.booking_id, Number(i.total)]));
  const modelByVehicle = new Map((models.data ?? []).map((m) => [m.vehicle_id, m]));

  // Per-vehicle cost model when saved, otherwise the workbook defaults.
  const basisFor = (vehicleId: string | null) => {
    const saved = vehicleId ? modelByVehicle.get(vehicleId) : undefined;
    let inputs: CostInputs = costDefaults;
    if (saved) {
      const parsed = costInputsSchema.safeParse(saved.inputs);
      if (parsed.success) inputs = parsed.data;
    }
    const c = calculateCostModel(inputs);
    return { basis: { cashMonth: c.cashMonth, kmMonth: c.kmMonth, shiftHours: inputs.shiftHours, daysMonth: inputs.daysMonth }, name: saved?.name ?? null };
  };

  const rows = bookings.data ?? [];
  const trips: TripInput[] = rows.map((b) => ({
    id: b.id,
    reference: b.reference,
    service: b.service,
    quotedPrice: b.quoted_price == null ? null : Number(b.quoted_price),
    invoiceTotal: invoiceByBooking.get(b.id) ?? null,
    distanceKm: b.gps_distance_km != null ? Number(b.gps_distance_km) : b.approved_distance_km != null ? Number(b.approved_distance_km) : null,
    hours: b.hours,
    startAt: b.actual_start_at,
    endAt: b.actual_end_at,
    pickupAt: b.pickup_at,
    fareMode: b.fare_mode,
    kmRate: b.km_rate_snapshot == null ? null : Number(b.km_rate_snapshot),
  }));

  // Use the first trip's vehicle model as the shared basis (single-model
  // fleets); the panel shows which model drove the estimate.
  const { basis, name } = basisFor(rows[0]?.fleet_vehicle_id ?? null);
  return { ...analyzeTrips(trips, basis), modelName: name };
}

export const tripAnalysisData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return loadTripAnalysis();
  });

export type TripAnalysisData = Awaited<ReturnType<typeof tripAnalysisData>>;

// AI narrative: explains which completed trips lost money and why.
export const analyzeTripProfitability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ analysis: string | null; error: string | null }> => {
    await assertAdmin(context);
    const apiKey = process.env["GEMINI_API_KEY"] || process.env["GOOGLE_GENERATIVE_AI_API_KEY"];
    if (!apiKey) return { analysis: null, error: "AI_NOT_CONFIGURED" };

    const summary = await loadTripAnalysis();
    if (summary.trips.length === 0) return { analysis: null, error: "NO_TRIPS" };
    const losing = summary.trips.filter((t) => t.status === "losing");

    try {
      const { createGoogleGenerativeAI } = await import("@ai-sdk/google");
      const { streamText } = await import("ai");
      const provider = createGoogleGenerativeAI({ apiKey });

      const compact = summary.trips.slice(0, 50).map((t) => ({
        ref: t.reference,
        service: t.service,
        revenue: t.revenue,
        estimatedCost: t.estimatedCost,
        margin: t.margin,
        distanceKm: t.distanceKm,
        hours: t.hours,
        status: t.status,
      }));

      const result = streamText({
        model: provider(process.env["GEMINI_MODEL"] || "gemini-2.5-flash-lite"),
        maxOutputTokens: 2500,
        maxRetries: 0,
        system:
          "أنت محلل مالي لأسطول نقل فاخر. حلّل الرحلات المكتملة بناءً على البيانات المرسلة: الإيراد مقابل التكلفة التقديرية (محسوبة من نموذج تكلفة يدخله المدير: مسافة × تكلفة الكيلومتر + ساعات × تكلفة الساعة). اكتب بالعربية، باختصار ووضوح: (1) ملخص الأداء العام، (2) الرحلات الخاسرة مع أسباب محتملة لكل منها (سعر كيلومتر منخفض، مسافة طويلة، مدة طويلة، خصم مرتفع)، (3) توصيات عملية لرفع الربحية. لا تخترع أرقامًا غير موجودة في البيانات.",
        messages: [
          {
            role: "user",
            content: JSON.stringify({
              windowDays: summary.windowDays,
              perKmCost: summary.perKmCost,
              perHourCost: summary.perHourCost,
              totals: summary.totals,
              losingCount: losing.length,
              trips: compact,
            }),
          },
        ],
      });

      const text = (await result.text).trim();
      if (!text) return { analysis: null, error: "AI_EMPTY" };
      return { analysis: text, error: null };
    } catch (e) {
      const status = (e as { statusCode?: number })?.statusCode;
      if (status === 402 || status === 403) return { analysis: null, error: "AI_CREDITS" };
      console.error("trip profitability analysis failed", e);
      return { analysis: null, error: "AI_FAILED" };
    }
  });
