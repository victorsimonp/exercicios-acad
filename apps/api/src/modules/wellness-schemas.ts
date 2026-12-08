import { z } from 'zod';
const short = z.string().trim().min(1).max(120);
const number = (max: number) => z.number().min(0).max(max).nullable();
export const dateKey = z.iso.date();
export const planSchema = z.object({
  name: short,
  equipment: short,
  inclineUnit: z.enum(['unknown', 'percent', 'degrees']),
  steps: z
    .array(
      z
        .object({
          label: short,
          seconds: z.number().int().min(1).max(7200),
          incline: z.number().min(0).max(100),
          minSpeed: z.number().min(0).max(60),
          maxSpeed: z.number().min(0).max(60),
        })
        .refine(
          (step) => step.minSpeed <= step.maxSpeed,
          'A velocidade máxima deve ser maior ou igual à mínima.',
        ),
    )
    .min(1)
    .max(40)
    .refine(
      (steps) => steps.reduce((sum, step) => sum + step.seconds, 0) <= 86400,
      'O protocolo deve durar até 24 horas.',
    ),
});
export const actualSchema = z.object({
  seconds: z.number().int().min(1).max(86400),
  inclineUnit: planSchema.shape.inclineUnit.optional(),
  speed: number(60),
  incline: number(100),
  distance: number(500),
  heartRate: z.number().int().min(20).max(260).nullable(),
  effort: z.number().int().min(1).max(10).nullable(),
  notes: z.string().max(1000),
});
export const foodSchema = z.object({
  name: short,
  quantity: number(100000),
  unit: z.string().max(40),
  calories: number(20000),
  protein_g: number(2000),
  carbs_g: number(5000),
  fat_g: number(2000),
});
export const estimateSchema = z.object({
  confidence: z.enum(['low', 'medium', 'high']),
  assumptions: z.array(z.string().max(350)).max(20),
});
export const analysisSchema = estimateSchema.extend({
  foods: z.array(foodSchema).min(1).max(40),
  estimated_total_calories: number(100000),
});
export const mealSchema = z.object({
  date: dateKey,
  time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  name: short,
  description: z.string().max(2000),
  items: z
    .array(
      foodSchema.extend({
        notes: z.string().max(500),
        source: z.enum(['manual', 'groq', 'taco', 'corrected']),
      }),
    )
    .min(1)
    .max(40),
  estimate: estimateSchema.nullable(),
});
export const waterSchema = z.object({
  date: dateKey,
  ml: z.number().int().min(1).max(10000),
});
export const settingsSchema = z.object({
  profile: z.object({
    weight: z.number().positive().max(700).optional(),
    height: z.number().positive().max(300).optional(),
    age: z.number().int().positive().max(130).optional(),
    objective: z.string().max(500).optional(),
    cardioPreference: z.string().max(500).optional(),
  }),
  goals: z.object({
    calories: z.number().positive().max(20000).optional(),
    protein: z.number().positive().max(2000).optional(),
    carbs: z.number().positive().max(5000).optional(),
    fat: z.number().positive().max(2000).optional(),
    water: z.number().int().positive().max(20000).optional(),
  }),
});
