import { z } from "zod";

export const demandSchema = z.object({
  demand: z.string().min(6, "需求描述太短")
});

export const taskSchema = z.object({
  module: z.string(),
  item: z.string(),
  owner: z.string(),
  complexity: z.enum(["S", "M", "L"]),
  output: z.string()
});

export const riskSchema = z.object({
  level: z.enum(["high", "medium", "low"]),
  title: z.string(),
  mitigation: z.string()
});

export const estimateSchema = z.object({
  frontendDays: z.number().nonnegative(),
  backendDays: z.number().nonnegative(),
  testingDays: z.number().nonnegative(),
  totalDays: z.number().nonnegative()
});
