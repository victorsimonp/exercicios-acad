import { afterEach, expect, test, vi } from 'vitest';
import {
  cardioEnergy,
  cardioStep,
  elapsedSeconds,
  originalCardio,
  strengthEnergy,
  totalSeconds,
  weekStart,
  wellnessDate,
} from '@ht/shared/wellness';
import { analyzeMeal, openKey, sealKey, testGroq } from './groq.js';
import { useTacoComposition } from './taco.js';

test('a TACO requer correspondência exata e converte o peso em kcal e macros', () => {
  const food = {
    name: 'Arroz, tipo 1, cozido',
    quantity: 150,
    unit: 'g',
    calories: null,
    carbs_g: null,
    protein_g: null,
    fat_g: null,
  };
  expect(useTacoComposition(food)).toMatchObject({
    source: 'taco',
    reference: 3,
    calories: 192,
    carbs_g: 42.2,
    protein_g: 3.8,
    fat_g: 0.3,
  });
  expect(useTacoComposition({ ...food, name: 'Arroz' })).toBeNull();
  expect(useTacoComposition({ ...food, unit: 'colheres' })).toBeNull();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test('protocolo original e cronômetro respeitam as nove transições', () => {
  expect(totalSeconds(originalCardio)).toBe(1260);
  expect(originalCardio.inclineUnit).toBe('unknown');
  expect(
    originalCardio.steps.map((step) => [
      step.seconds,
      step.incline,
      step.minSpeed,
      step.maxSpeed,
    ]),
  ).toEqual(
    [4, 6, 8, 10, 12, 10, 8, 6, 4].map((incline, index) => [
      index === 0 ? 300 : 120,
      incline,
      4,
      5,
    ]),
  );
  [0, 300, 420, 540, 660, 780, 900, 1020, 1140].forEach((second, index) => {
    expect(cardioStep(originalCardio, second)).toBe(index);
    if (second) expect(cardioStep(originalCardio, second - 1)).toBe(index - 1);
  });
  expect(elapsedSeconds(0, 1000, 310500, 1260)).toBe(309);
  expect(elapsedSeconds(309500, null, 500000, 1260)).toBe(309);
  expect(elapsedSeconds(309500, 500000, 613000, 1260)).toBe(422);
  expect(elapsedSeconds(309500, 500000, 3000000, 1260)).toBe(1260);
});
test('datas em Brasília e estimativas condicionadas aos dados informados', () => {
  expect(wellnessDate(new Date('2026-11-23T02:59:00Z'))).toBe('2026-11-22');
  expect(wellnessDate(new Date('2026-11-23T03:00:00Z'))).toBe('2026-11-23');
  expect(weekStart('2026-11-22')).toBe('2026-11-16');
  expect(strengthEnergy(70, 60)).toEqual({ min: 257, max: 441 });
  expect(strengthEnergy(undefined, 60)).toBeNull();
  const session = {
    id: 'id',
    workoutId: null,
    date: '2026-11-23',
    status: 'completed' as const,
    plan: originalCardio,
    actual: {
      seconds: 1200,
      speed: 4.5,
      incline: 4,
      distance: null,
      heartRate: null,
      effort: null,
      notes: '',
    },
  };
  expect(cardioEnergy(70, session)).toBeNull();
  expect(
    cardioEnergy(70, {
      ...session,
      plan: { ...originalCardio, inclineUnit: 'percent' },
    }),
  ).toBe(115);
});
test('credencial não pode ser decifrada por outro usuário', () => {
  vi.stubEnv('GROQ_ENCRYPTION_KEY', 'ab'.repeat(32));
  const key = 'gsk_exampleForTest';
  const sealed = sealKey(key, 'owner');
  expect(sealKey(key, 'owner')).not.toBe(sealed);
  expect(openKey(sealed, 'owner')).toBe(key);
  expect(() => openKey(sealed, 'another')).toThrow();
});
test('Groq valida estrutura, omite nutrientes sem quantidade e trata falhas', async () => {
  const key = 'test';
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const complete = (content: unknown, finish_reason = 'stop') =>
    new Response(
      JSON.stringify({
        choices: [
          { finish_reason, message: { content: JSON.stringify(content) } },
        ],
      }),
    );
  const sample = {
    foods: [
      {
        name: 'Arroz',
        quantity: null,
        unit: '',
        calories: 130,
        protein_g: 2,
        carbs_g: 25,
        fat_g: 2,
      },
    ],
    confidence: 'low',
    assumptions: [],
    estimated_total_calories: 130,
  };
  fetch.mockResolvedValueOnce(complete(sample));
  await expect(analyzeMeal(key, 'Arroz')).resolves.toMatchObject({
    estimated_total_calories: null,
    foods: [{ quantity: null, calories: null }],
  });
  fetch.mockResolvedValueOnce(complete({ foods: [] }));
  await expect(analyzeMeal(key, 'Arroz')).rejects.toThrow(/inválida/);
  fetch.mockResolvedValueOnce(complete(sample, 'length'));
  await expect(analyzeMeal(key, 'Arroz')).rejects.toThrow(/incompleta/);
  fetch.mockResolvedValueOnce(new Response('', { status: 429 }));
  await expect(analyzeMeal(key, 'Arroz')).rejects.toThrow(/Limite/);
  fetch.mockRejectedValueOnce(new Error('offline'));
  await expect(analyzeMeal(key, 'Arroz')).rejects.toThrow(/conectar/);
  fetch.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        data: [{ id: process.env.GROQ_MODEL || 'openai/gpt-oss-20b' }],
      }),
    ),
  );
  await expect(testGroq(key)).resolves.toMatchObject({ ok: true });
});
