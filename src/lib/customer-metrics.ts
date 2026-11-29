import { queryOptions } from "@tanstack/react-query";
import { customerMetrics } from "./operations.functions";
export const metricsQuery = queryOptions({ queryKey: ["customer-metrics"], queryFn: () => customerMetrics() });