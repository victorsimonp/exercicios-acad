import type { z } from 'zod';
import type { foodSchema } from './wellness-schemas.js';

// TACO, 4ª edição, tabela 1, por 100 g da parte comestível.
// https://nepa.unicamp.br/tabela-brasileira-de-composicao-de-alimentos-4a-edicao/
const composition = new Map([
  [
    'arroz tipo 1 cozido',
    { id: 3, kcal: 128, protein: 2.5, carbs: 28.1, fat: 0.2 },
  ],
  [
    'frango peito sem pele grelhado',
    { id: 410, kcal: 159, protein: 32, carbs: 0, fat: 2.5 },
  ],
  [
    'feijao carioca cozido',
    { id: 561, kcal: 76, protein: 4.8, carbs: 13.6, fat: 0.5 },
  ],
]);
export function useTacoComposition(food: z.infer<typeof foodSchema>) {
  const name = food.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/,/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const entry = composition.get(name);
  if (
    !entry ||
    food.quantity === null ||
    !['g', 'kg'].includes(food.unit.toLowerCase().trim())
  )
    return null;
  const portion =
    food.quantity / (food.unit.toLowerCase().trim() === 'kg' ? 0.1 : 100);
  return {
    ...food,
    source: 'taco' as const,
    reference: entry.id,
    calories: Math.round(entry.kcal * portion),
    protein_g: Math.round(entry.protein * portion * 10) / 10,
    carbs_g: Math.round(entry.carbs * portion * 10) / 10,
    fat_g: Math.round(entry.fat * portion * 10) / 10,
  };
}
