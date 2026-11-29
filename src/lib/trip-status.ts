export const TRIP_STEPS = ["pending", "assigned", "en_route", "arrived", "in_progress", "completed"] as const;
export type TripStep = (typeof TRIP_STEPS)[number];

/** Maps the booking status plus the driver's execution stage to the 6 customer-visible steps. Returns null when cancelled. */
export function tripStep(status: string, stage?: string | null): TripStep | null {
  if (status === "cancelled") return null;
  if (status === "completed") return "completed";
  if (status === "in_progress" || stage === "riding") return "in_progress";
  if (status === "driver_assigned") {
    if (stage === "arrived") return "arrived";
    if (stage === "en_route") return "en_route";
    return "assigned";
  }
  return "pending";
}
