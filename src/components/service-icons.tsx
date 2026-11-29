import { Building2, Clock, Map, Navigation, Plane, Repeat, Route as RouteIcon } from "lucide-react";
import type { ServiceType } from "@/lib/booking-rules";

export const SERVICE_ICON: Record<ServiceType, typeof Plane> = {
  point_to_point: Navigation,
  airport: Plane,
  hotel: Building2,
  hourly: Clock,
  intercity: RouteIcon,
  tourism: Map,
  scheduled_daily: Repeat,
};
