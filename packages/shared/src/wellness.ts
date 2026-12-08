export const originalCardio = {
  name: 'Cardio Inclinado Progressivo',
  equipment: 'Esteira',
  inclineUnit: 'unknown' as 'unknown' | 'percent' | 'degrees',
  steps: [
    'Aquecimento e adaptação',
    'Aumento gradual da intensidade',
    'Aumento da demanda muscular',
    'Fase de maior intensidade',
    'Pico de inclinação',
    'Redução inicial',
    'Recuperação ativa',
    'Redução progressiva',
    'Encerramento',
  ].map((label, index) => ({
    label,
    seconds: index === 0 ? 300 : 120,
    incline: [4, 6, 8, 10, 12, 10, 8, 6, 4][index],
    minSpeed: 4,
    maxSpeed: 5,
  })),
};
export type CardioPlan = typeof originalCardio;
export type CardioActual = {
  seconds: number;
  speed: number | null;
  incline: number | null;
  inclineUnit?: CardioPlan['inclineUnit'];
  distance: number | null;
  heartRate: number | null;
  effort: number | null;
  notes: string;
};
export type CardioSession = {
  id: string;
  workoutId: string | null;
  date: string;
  status: 'pending' | 'skipped' | 'completed';
  plan: CardioPlan;
  actual: CardioActual | null;
};
export type Food = {
  name: string;
  quantity: number | null;
  unit: string;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  notes: string;
  source: 'manual' | 'groq' | 'taco' | 'corrected';
};
export type Estimate = {
  confidence: 'low' | 'medium' | 'high';
  assumptions: string[];
};
export type Meal = {
  id: string;
  date: string;
  time: string;
  name: string;
  description: string;
  items: Food[];
  estimate: Estimate | null;
};
export type Water = { id: string; date: string; ml: number };
export type Profile = {
  weight?: number;
  height?: number;
  age?: number;
  objective?: string;
  cardioPreference?: string;
};
export type Goals = {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  water?: number;
};
export const totalSeconds = (plan: CardioPlan) =>
  plan.steps.reduce((sum, step) => sum + step.seconds, 0);
export function cardioStep(plan: CardioPlan, seconds: number) {
  let end = 0;
  const index = plan.steps.findIndex((step) => seconds < (end += step.seconds));
  return index < 0 ? plan.steps.length - 1 : index;
}
export function elapsedSeconds(
  accumulated: number,
  startedAt: number | null,
  now: number,
  limit: number,
) {
  return Math.min(
    limit,
    Math.floor(
      (accumulated + (startedAt === null ? 0 : Math.max(0, now - startedAt))) /
        1000,
    ),
  );
}
export function wellnessDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
export function shiftDate(date: string, days: number) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function weekStart(date: string) {
  return shiftDate(
    date,
    -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7),
  );
}
export function nutritionTotals(meals: Meal[]) {
  const foods = meals.flatMap((meal) => meal.items);
  function total(key: 'calories' | 'protein_g' | 'carbs_g' | 'fat_g') {
    const known = foods.flatMap((food) => food[key] ?? []);
    return known.length
      ? Math.round(known.reduce((sum, value) => sum + value, 0) * 10) / 10
      : null;
  }
  return {
    calories: total('calories'),
    protein: total('protein_g'),
    carbs: total('carbs_g'),
    fat: total('fat_g'),
    incomplete: foods.some((food) =>
      [food.calories, food.protein_g, food.carbs_g, food.fat_g].includes(null),
    ),
  };
}
export function strengthEnergy(weight: number | undefined, minutes: number) {
  if (!weight || minutes <= 0 || minutes > 1440) return null;
  // Adult Compendium 02054 (3.5 MET) and 02050 (6 MET).
  const kcalPerMet = (3.5 * weight * minutes) / 200;
  return { min: Math.round(3.5 * kcalPerMet), max: Math.round(6 * kcalPerMet) };
}
export function cardioEnergy(
  weight: number | undefined,
  session: CardioSession,
) {
  const actual = session.actual;
  if (!weight || !actual || session.plan.equipment.toLowerCase() !== 'esteira')
    return null;
  const speed =
    actual.speed ??
    (actual.distance === null
      ? null
      : (actual.distance * 3600) / actual.seconds);
  const grade = actual.incline;
  if (
    speed === null ||
    speed < 3.2 ||
    speed > 5.6 ||
    (actual.inclineUnit ?? session.plan.inclineUnit) !== 'percent' ||
    grade === null ||
    grade < 0 ||
    grade > 20
  )
    return null;
  // ACSM steady-state walking equation. Speed in m/min, grade as a fraction.
  const metersPerMinute = (speed * 1000) / 60;
  const oxygen =
    3.5 + 0.1 * metersPerMinute + (1.8 * metersPerMinute * grade) / 100;
  return Math.round((((oxygen * weight) / 200) * actual.seconds) / 60);
}
