import { z } from "zod";

// Literal template inputs from New_Massar.xlsx!Inputs row 5. They are estimates,
// never fleet, payroll or expense records. The owner replaces V5 with 350.
export const costDefaults = {
  purchase: 1603333, deposit: 0, carInstalment: 44537, carPaymentsLeft: 36,
  gasInstalment: 0, gasPaymentsLeft: 0, insuranceYear: 21015, licenseYear: 5000,
  overheadMonth: 1000, serviceCost: 7600, serviceEveryKm: 10000,
  tyresCost: 18000, tyresLifeKm: 70000, batteryCost: 2500, batteryLifeMonths: 18,
  washPrice: 140, washesMonth: 4, shiftWage: 500, shiftHours: 12,
  daysMonth: 29, kmDay: 350, deadKmDay: 49, gasCycle: 0, petrolCycle: 8,
  cycleKm: 100, gasPrice: 0, petrolPrice: 22.25, resale: 1453000, yearsToSale: 3,
  didiCommission: 8, indriveCommission: 13, uberLowCommission: 22, uberHighCommission: 25,
};
export type CostInputs = typeof costDefaults;
export type CostKey = keyof CostInputs;
export const costKeys = Object.keys(costDefaults) as CostKey[];
const positive: CostKey[] = ["serviceEveryKm", "tyresLifeKm", "batteryLifeMonths", "shiftHours", "daysMonth", "kmDay", "cycleKm", "yearsToSale"];
export const costInputsSchema = z.record(z.string(), z.number().finite().min(0)).transform((v) => ({ ...costDefaults, ...v } as CostInputs)).superRefine((v, ctx) => {
  for (const key of positive) if (v[key] <= 0) ctx.addIssue({ code: "custom", path: [key], message: "POSITIVE_REQUIRED" });
  if (v.deadKmDay >= v.kmDay) ctx.addIssue({ code: "custom", path: ["deadKmDay"], message: "NO_BILLABLE_DISTANCE" });
  for (const key of ["didiCommission", "indriveCommission", "uberLowCommission", "uberHighCommission"] as const) if (v[key] >= 100) ctx.addIssue({ code: "custom", path: [key], message: "INVALID_COMMISSION" });
});
export function calculateCostModel(input: CostInputs) {
  const v = costInputsSchema.parse(input);
  const kmMonth = v.daysMonth * v.kmDay;
  const fuelKm = (v.gasCycle * v.gasPrice + v.petrolCycle * v.petrolPrice) / v.cycleKm;
  const maintenanceKm = v.serviceCost / v.serviceEveryKm;
  const tyresKm = v.tyresCost / v.tyresLifeKm;
  const depreciationMonth = (v.purchase - v.resale) / (v.yearsToSale * 12);
  const components = {
    fuel: kmMonth * fuelKm, maintenance: kmMonth * maintenanceKm, tyres: kmMonth * tyresKm,
    battery: v.batteryCost / v.batteryLifeMonths, washing: v.washPrice * v.washesMonth,
    wages: v.shiftWage * v.daysMonth, insurance: v.insuranceYear / 12, license: v.licenseYear / 12,
    overhead: v.overheadMonth, gasInstalment: v.gasInstalment, depreciation: depreciationMonth,
  };
  const economicMonth = Object.values(components).reduce((a, b) => a + b, 0);
  // The owner explicitly chose the existing G11 formula, including depreciation.
  const cashMonth = economicMonth + v.carInstalment;
  const cashDay = cashMonth / v.daysMonth;
  const cashKm = cashMonth / kmMonth;
  const billableKmDay = v.kmDay - v.deadKmDay;
  const breakEven = [v.didiCommission, v.indriveCommission, v.uberLowCommission, v.uberHighCommission].map((pct) => ({ percent: pct, month: cashMonth / (1 - pct / 100), day: cashDay / (1 - pct / 100), perBillableKm: cashDay / (1 - pct / 100) / billableKmDay }));
  return { kmMonth, fuelKm, maintenanceKm, tyresKm, depreciationMonth, components, economicMonth, cashMonth, cashDay, cashKm, cashHour: cashMonth / (v.shiftHours * v.daysMonth), economicKm: economicMonth / kmMonth, billableKmDay, breakEven };
}