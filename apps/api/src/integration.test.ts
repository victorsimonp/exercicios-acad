import { beforeAll, afterAll, describe, expect, test, vi } from 'vitest';
import { originalCardio, wellnessDate } from '@ht/shared/wellness';
import type { VerifiedIdentity } from './modules/identity.js';
const identities = vi.hoisted(() => new Map<string, VerifiedIdentity>());
vi.mock('./modules/supabase.js', () => ({
  verifyAccessToken: async (token: string) => identities.get(token) ?? null,
}));
import type {
  Program,
  Session,
  ExerciseSet,
  Prescription,
  Workout,
} from '@ht/shared';
import { buildApp } from './app.js';
import { prisma, asIdentity, migrationDatabase, closeDatabases } from './db.js';
import { seedCatalog } from './modules/seed.js';
import { cleanupUser } from './testing/cleanup-user.js';
import { volume } from './modules/training.js';
const app = buildApp('http://localhost:5173');
const users: string[] = [];
let cookie = '';
let otherCookie = '';
let p: Program;
let s: Session;
const request = async (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
  auth = cookie,
) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    payload,
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
  });
const body = (e: Prescription) => ({
  exerciseId: e.exerciseId,
  order: e.order,
  targetSets: e.targetSets,
  minReps: e.minReps,
  maxReps: e.maxReps,
  targetRirMin: e.targetRirMin,
  targetRirMax: e.targetRirMax,
  restSeconds: e.restSeconds,
  restMaxSeconds: e.restMaxSeconds,
  notes: e.notes,
});
beforeAll(async () => {
  if (
    !['localhost', '127.0.0.1'].includes(
      new URL(process.env.DATABASE_URL ?? '').hostname,
    )
  )
    throw new Error(
      'Esta suíte usa PostgreSQL local. Use o smoke específico para o Supabase.',
    );
  await seedCatalog();
  await app.ready();
  for (let i = 0; i < 2; i++) {
    const token = crypto.randomUUID();
    identities.set(token, {
      id: crypto.randomUUID(),
      name: 'Teste automatizado',
      email: `test-${crypto.randomUUID()}@example.invalid`,
    });
    const r = await request('GET', '/auth/me', undefined, token);
    expect(r.statusCode).toBe(200);
    users.push(r.json().id);
    if (i === 0) cookie = token;
    else otherCookie = token;
  }
  p = (await request('GET', '/programs')).json<Program[]>()[0];
}, 30000);
afterAll(async () => {
  // Remove only users created by this run and their data, preserving real profiles.
  for (const userId of users)
    await prisma.$transaction((tx) => cleanupUser(tx, userId));
  await app.close();
  await closeDatabases();
}, 30000);
describe.sequential('API com PostgreSQL real', () => {
  test('sessão ativa, exclusão isolada e finalização com séries extras e carga zero', async () => {
    for (const count of [1, 3]) {
      const created = await request('POST', '/sessions', {
        workoutTemplateId: p.workouts[0].id,
        weekNumber: 1,
        idempotencyKey: crypto.randomUUID(),
      });
      expect(created.statusCode).toBe(201);
      const session = created.json<Session>();
      const path = `/sessions/${session.id}`;
      const exercise = session.exercises[0];
      expect((await request('GET', '/sessions/active')).json().id).toBe(
        session.id,
      );
      expect((await request('POST', `${path}/complete`)).statusCode).toBe(400);
      for (const setType of ['warmup', 'work']) {
        const extra = (
          await request('POST', `${path}/sets`, {
            sessionExerciseId: exercise.id,
            setType,
          })
        ).json<ExerciseSet>();
        if (setType === 'work') {
          expect(
            (
              await request('PATCH', `${path}/sets/${extra.id}`, {
                weight: 100,
                actualReps: 10,
                rir: 2,
                completed: true,
                weightBasis: 'total',
                revision: 0,
              })
            ).statusCode,
          ).toBe(200);
        }
        expect(
          (
            await request(
              'DELETE',
              `${path}/sets/${extra.id}`,
              undefined,
              otherCookie,
            )
          ).statusCode,
        ).toBe(404);
        expect(
          (await request('DELETE', `${path}/sets/${extra.id}`)).statusCode,
        ).toBe(204);
        const read = (await request('GET', path)).json<Session>();
        expect(read.exercises[0].sets.map((a) => a.id)).toEqual(
          exercise.sets.map((a) => a.id),
        );
        expect(read.exercises[0].prescribedSetsSnapshot).toBe(
          exercise.prescribedSetsSnapshot,
        );
        expect(volume(read.exercises.flatMap((e) => e.sets))).toBe(0);
      }
      for (let i = 0; i < count; i++) {
        const extra = (
          await request('POST', `${path}/sets`, {
            sessionExerciseId: exercise.id,
            setType: 'work',
          })
        ).json<ExerciseSet>();
        expect(
          (
            await request('PATCH', `${path}/sets/${extra.id}`, {
              weight: 0,
              actualReps: 10,
              rir: 0,
              completed: true,
              weightBasis: 'total',
              revision: 0,
            })
          ).statusCode,
        ).toBe(200);
      }
      const completion = await request(
        'POST',
        `${path}/complete`,
        count === 3 ? { strengthDurationMinutes: 60 } : undefined,
      );
      expect(completion.statusCode).toBe(200);
      expect(completion.json().strengthDurationMinutes).toBe(
        count === 3 ? 60 : null,
      );
      const pending = (await request('GET', `${path}/cardio`)).json();
      expect(pending).toMatchObject({
        workoutId: session.id,
        status: 'pending',
        plan: originalCardio,
      });
      expect((await request('POST', `${path}/complete`)).statusCode).toBe(200);
      expect((await request('GET', `${path}/cardio`)).json().id).toBe(
        pending.id,
      );
      expect(
        (await request('GET', `${path}/cardio`, undefined, otherCookie)).json(),
      ).toBeNull();
      if (count === 1) {
        expect(
          (
            await request('PATCH', `/cardio/sessions/${pending.id}`, {
              status: 'skipped',
            })
          ).json().status,
        ).toBe('skipped');
      } else {
        expect((await request('GET', '/cardio')).json().sessions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: pending.id, status: 'pending' }),
          ]),
        );
        const actual = {
          seconds: 1120,
          speed: 4.5,
          incline: 6,
          distance: null,
          heartRate: null,
          effort: 7,
          notes: '',
        };
        expect(
          (
            await request('PATCH', `/cardio/sessions/${pending.id}`, {
              status: 'completed',
              actual,
            })
          ).json().actual,
        ).toEqual(actual);
      }
      expect((await request('GET', path)).json().status).toBe('completed');
      expect((await request('GET', '/sessions/active')).json()?.id).not.toBe(
        session.id,
      );
      expect(
        (await request('DELETE', `${path}/sets/${exercise.sets[0].id}`))
          .statusCode,
      ).toBe(409);
    }
  }, 15000);
  test('protocolos editáveis preservam a cópia das etapas na sessão', async () => {
    const plan = { ...originalCardio, name: 'Personalizado' };
    const protocol = (await request('POST', '/cardio/protocols', plan)).json();
    expect(
      (await request('POST', '/cardio/default', { id: protocol.id }))
        .statusCode,
    ).toBe(200);
    const id = crypto.randomUUID();
    const session = await request('POST', '/cardio/sessions', {
      protocolId: null,
      id,
    });
    expect(session.json().plan).toEqual(plan);
    const steps = plan.steps.slice(1).reverse();
    expect(
      (
        await request('PATCH', `/cardio/protocols/${protocol.id}`, {
          ...plan,
          steps,
        })
      ).json().plan.steps,
    ).toEqual(steps);
    expect(
      (
        await request('POST', '/cardio/sessions', { protocolId: null, id })
      ).json().plan,
    ).toEqual(plan);
    expect((await request('GET', '/cardio')).json().defaultPlan.steps).toEqual(
      steps,
    );
    expect(
      (await request('POST', '/cardio/default', { id: null })).statusCode,
    ).toBe(200);
    expect((await request('GET', '/cardio')).json().defaultPlan).toEqual(
      originalCardio,
    );
  });
  test('refeições, hidratação, totais e regras de isolamento', async () => {
    const date = wellnessDate();
    const item = {
      name: 'Arroz',
      quantity: 100,
      unit: 'g',
      calories: 130,
      protein_g: 2,
      carbs_g: 28,
      fat_g: null,
      notes: '',
      source: 'manual',
    };
    const meal = {
      date,
      time: '12:00',
      name: 'Almoço',
      description: '',
      estimate: null,
      items: [item, { ...item, name: 'Feijão' }],
    };
    const created = await request('POST', '/meals', meal);
    expect(created.statusCode).toBe(200);
    const id = created.json().id;
    const edit = {
      ...meal,
      items: [{ ...item, calories: 125, quantity: 95, source: 'corrected' }],
    };
    expect((await request('PATCH', `/meals/${id}`, edit)).json().items).toEqual(
      edit.items,
    );
    expect(
      (await request('PATCH', `/meals/${id}`, edit, otherCookie)).statusCode,
    ).toBe(404);
    expect((await request('POST', '/water', { date, ml: -1 })).statusCode).toBe(
      400,
    );
    const water = (await request('POST', '/water', { date, ml: 200 })).json();
    expect(
      (await request('PATCH', `/water/${water.id}`, { date, ml: 250 })).json()
        .ml,
    ).toBe(250);
    expect(
      (
        await request('PATCH', '/wellness/settings', {
          profile: { weight: 70 },
          goals: { water: 500 },
        })
      ).statusCode,
    ).toBe(200);
    const summary = (
      await request('GET', `/wellness/summary?date=${date}`)
    ).json();
    expect(
      summary.days.find((day: { date: string }) => day.date === date),
    ).toMatchObject({ calories: 125, water: 250, incomplete: true });
    const other = [...identities.values()][1];
    expect(await asIdentity(other, (tx) => tx.waterIntake.findMany())).toEqual(
      [],
    );
    expect(await asIdentity(other, (tx) => tx.meal.findMany())).toEqual([]);
    await expect(
      asIdentity(other, (tx) =>
        tx.waterIntake.create({ data: { userId: users[0], ml: 1, date } }),
      ),
    ).rejects.toThrow();
    expect(
      (await request('DELETE', `/water/${water.id}`, undefined, otherCookie))
        .statusCode,
    ).toBe(404);
    expect((await request('DELETE', `/meals/${id}`)).statusCode).toBe(204);
    expect((await request('DELETE', `/water/${water.id}`)).statusCode).toBe(
      204,
    );
    expect((await request('GET', `/wellness/log?date=${date}`)).json()).toEqual(
      { meals: [], water: [] },
    );
  });
  test('chave Groq é criptografada e consultas retornam somente status', async () => {
    vi.stubEnv('GROQ_ENCRYPTION_KEY', '01'.repeat(32));
    const secret = 'gsk_testFixture1234567890';
    try {
      expect(
        (await request('PATCH', '/ai/groq', { key: secret })).json(),
      ).toEqual({ configured: true });
      expect((await request('GET', '/ai/groq')).json()).toEqual({
        configured: true,
      });
      expect(
        (await request('GET', '/ai/groq', undefined, otherCookie)).json(),
      ).toEqual({ configured: false });
      const row = await migrationDatabase.aIProviderSettings.findUniqueOrThrow({
        where: { userId: users[0] },
      });
      expect(row.encryptedKey).not.toContain(secret);
      const other = [...identities.values()][1];
      expect(
        await asIdentity(other, (tx) => tx.aIProviderSettings.findMany()),
      ).toEqual([]);
      const description = 'Dois ovos mexidos';
      const fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    foods: [
                      {
                        name: 'Ovos',
                        quantity: 2,
                        unit: 'unidade',
                        calories: 140,
                        protein_g: 12,
                        carbs_g: 1,
                        fat_g: 10,
                      },
                    ],
                    confidence: 'medium',
                    assumptions: ['Porção estimada'],
                    estimated_total_calories: 140,
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
      vi.stubGlobal('fetch', fetch);
      expect(
        (await request('POST', '/ai/groq/analyze', { description })).json(),
      ).toMatchObject({ estimated_total_calories: 140 });
      expect(
        await migrationDatabase.meal.count({ where: { userId: users[0] } }),
      ).toBe(0);
      fetch.mockResolvedValue(new Response('', { status: 429 }));
      expect(
        (await request('POST', '/ai/groq/analyze', { description })).statusCode,
      ).toBe(422);
      for (let i = 0; i < 6; i++)
        expect(
          (await request('POST', '/ai/groq/analyze', { description }))
            .statusCode,
        ).toBe(422);
      expect(
        (await request('POST', '/ai/groq/analyze', { description })).statusCode,
      ).toBe(429);
      expect(fetch).toHaveBeenCalledTimes(8);
      expect((await request('DELETE', '/ai/groq')).json()).toEqual({
        configured: false,
      });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  test('RLS filtra uma consulta sem filtro de proprietário e bloqueia escrita cruzada', async () => {
    const [a, b] = [...identities.values()];
    const visible = await asIdentity(a, (tx) => tx.trainingProgram.findMany());
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.every((program) => program.userId === users[0])).toBe(true);
    expect(
      await asIdentity(b, (tx) =>
        tx.trainingProgram.findUnique({ where: { id: p.id } }),
      ),
    ).toBeNull();
    await expect(
      asIdentity(b, (tx) =>
        tx.trainingProgram.update({
          where: { id: p.id },
          data: { name: 'Não autorizado' },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      asIdentity(a, (tx) =>
        tx.trainingProgram.update({
          where: { id: p.id },
          data: { userId: users[1] },
        }),
      ),
    ).rejects.toThrow();
    expect(
      (
        await migrationDatabase.trainingProgram.findUniqueOrThrow({
          where: { id: p.id },
        })
      ).userId,
    ).toBe(users[0]);
  });
  test('RLS das tabelas filhas impede inserir série em sessão de outro usuário', async () => {
    const [a, b] = [...identities.values()];
    const response = await request('POST', '/sessions', {
      workoutTemplateId: p.workouts[0].id,
      weekNumber: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.statusCode).toBe(201);
    const exercise = response.json<Session>().exercises[0];
    expect(
      await asIdentity(b, (tx) =>
        tx.sessionExercise.findUnique({ where: { id: exercise.id } }),
      ),
    ).toBeNull();
    await expect(
      asIdentity(b, (tx) =>
        tx.exerciseSet.create({
          data: {
            sessionExerciseId: exercise.id,
            setNumber: 99,
            prescribedRepsMin: 6,
            prescribedRepsMax: 10,
          },
        }),
      ),
    ).rejects.toThrow();
    const own = await asIdentity(a, (tx) =>
      tx.sessionExercise.findUnique({ where: { id: exercise.id } }),
    );
    expect(own?.id).toBe(exercise.id);
  });
  test('perfil legado só é vinculado após identidade verificada e mantém os programas', async () => {
    const email = `legacy-${crypto.randomUUID()}@example.invalid`;
    const legacy = await migrationDatabase.user.create({
      data: { name: 'Legado de teste', email },
    });
    users.push(legacy.id);
    const old = await migrationDatabase.trainingProgram.create({
      data: {
        userId: legacy.id,
        name: 'Ciclo preservado',
        startDate: new Date(),
      },
    });
    const token = crypto.randomUUID();
    identities.set(token, {
      id: crypto.randomUUID(),
      email,
      name: 'Nome do cadastro',
    });
    const r = await request('GET', '/auth/me', undefined, token);
    expect(r.statusCode).toBe(200);
    expect(r.json().id).toBe(legacy.id);
    const profiles = await migrationDatabase.trainingProgram.findMany({
      where: { userId: legacy.id },
    });
    expect(profiles.map((p) => p.id)).toEqual([old.id]);
  });
  test('agenda, reagenda, vincula a sessão e preserva as datas anteriores', async () => {
    const w = p.workouts[0];
    const created = await request('POST', '/schedules', {
      workoutTemplateId: w.id,
      scheduledDate: '2026-11-01T03:00:00.000Z',
    });
    expect(created.statusCode).toBe(201);
    const scheduleId = created.json().id;
    expect(
      (
        await request(
          'PATCH',
          `/schedules/${scheduleId}`,
          { notes: 'indevido' },
          otherCookie,
        )
      ).statusCode,
    ).toBe(404);
    const moved = await request('PATCH', `/schedules/${scheduleId}`, {
      scheduledDate: '2026-11-04T03:00:00.000Z',
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json().previousDates).toHaveLength(1);
    const started = await request('POST', '/sessions', {
      workoutTemplateId: w.id,
      weekNumber: 1,
      idempotencyKey: crypto.randomUUID(),
      scheduleId,
    });
    expect(started.statusCode).toBe(201);
    const session = started.json<Session>();
    const set = session.exercises[0].sets.find((a) => a.setType === 'work')!;
    expect(
      (
        await request('PATCH', `/sessions/${session.id}/sets/${set.id}`, {
          weight: 0,
          actualReps: 10,
          rir: 2,
          completed: true,
          weightBasis: 'total',
          revision: 0,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request('POST', `/sessions/${session.id}/complete`)).statusCode,
    ).toBe(200);
    const schedules = (await request('GET', '/schedules')).json();
    expect(schedules[0].status).toBe('completed');
    expect(
      (
        await request('PATCH', `/schedules/${scheduleId}`, {
          scheduledDate: '2026-11-05T03:00:00.000Z',
        })
      ).statusCode,
    ).toBe(409);
  });
  test('metadados secundários são ponderados e preservados após edição', async () => {
    const created = await request('POST', '/exercises', {
      name: 'Supino reto halter (personalizado)',
      primaryMuscleGroupId: 'muscle-0',
      secondaryMuscles: [{ muscleGroupId: 'muscle-5', emphasis: 0.5 }],
      weightBasis: 'per_dumbbell',
    });
    expect(created.statusCode).toBe(201);
    const e = created.json();
    const w = p.workouts[2];
    const item = await request('POST', `/workouts/${w.id}/exercises`, {
      ...body(w.exercises[0]),
      exerciseId: e.id,
    });
    expect(item.statusCode).toBe(201);
    const result = await request('POST', '/sessions', {
      workoutTemplateId: w.id,
      weekNumber: 3,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(result.statusCode).toBe(201);
    const session = result.json<Session>();
    const last = session.exercises.at(-1)!;
    const set = last.sets.find((s) => s.setType === 'work')!;
    await request('PATCH', `/sessions/${session.id}/sets/${set.id}`, {
      weight: 0,
      actualReps: 10,
      rir: 2,
      completed: true,
      weightBasis: 'per_dumbbell',
      revision: 0,
    });
    await request('POST', `/sessions/${session.id}/complete`);
    expect(
      (await request('GET', '/analytics/dashboard')).json().muscleVolume[
        'Tríceps'
      ].secondary,
    ).toBe(0.5);
    expect(
      (
        await request('PATCH', `/exercises/${e.id}`, {
          name: e.name,
          primaryMuscleGroupId: 'muscle-0',
          secondaryMuscles: [],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request('GET', '/analytics/dashboard')).json().muscleVolume[
        'Tríceps'
      ].secondary,
    ).toBe(0.5);
    await request('DELETE', `/workouts/${w.id}/exercises/${item.json().id}`);
  });
  test('autenticação e autorização por proprietário', async () => {
    expect((await request('GET', '/programs', undefined, '')).statusCode).toBe(
      401,
    );
    expect(
      (await request('GET', `/programs/${p.id}`, undefined, otherCookie))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await request(
          'GET',
          `/workouts/${p.workouts[0].id}`,
          undefined,
          otherCookie,
        )
      ).statusCode,
    ).toBe(404);
  });
  test('seed contém oito fichas e 32 exercícios, sem cargas fictícias', async () => {
    expect(p.workouts).toHaveLength(8);
    expect(p.workouts.every((w) => w.exercises.length === 4)).toBe(true);
    const catalog = (await request('GET', '/exercises')).json();
    expect(catalog.total).toBeGreaterThanOrEqual(32);
    expect(p.workouts[0].exercises[0].exercise.name).toBe(
      'Supino inclinado smith banco 30°',
    );
  });
  test('iniciar sessão é idempotente e aplica duas séries na semana 1', async () => {
    const input = {
      workoutTemplateId: p.workouts[0].id,
      weekNumber: 1,
      idempotencyKey: crypto.randomUUID(),
    };
    const r = await request('POST', '/sessions', input);
    expect(r.statusCode).toBe(201);
    s = r.json<Session>();
    expect(s.exercises[0].prescribedSetsSnapshot).toBe(2);
    expect(s.exercises[0].sets.every((a) => a.weight === null)).toBe(true);
    expect((await request('POST', '/sessions', input)).json().id).toBe(s.id);
    expect(
      (await request('GET', `/sessions/${s.id}`, undefined, otherCookie))
        .statusCode,
    ).toBe(404);
  });
  test('registra carga/reps/RIR, persiste após nova leitura e protege revisões', async () => {
    const set = s.exercises[0].sets.find((a) => a.setType === 'work')!;
    const d = {
      weight: 40,
      actualReps: 10,
      rir: 2,
      completed: true,
      weightBasis: 'total',
      revision: 0,
    };
    const r = await request('PATCH', `/sessions/${s.id}/sets/${set.id}`, d);
    expect(r.statusCode).toBe(200);
    expect(
      (await request('PATCH', `/sessions/${s.id}/sets/${set.id}`, d))
        .statusCode,
    ).toBe(409);
    s = (await request('GET', `/sessions/${s.id}`)).json<Session>();
    expect(s.exercises[0].sets.find((a) => a.id === set.id)?.weight).toBe('40');
    expect(
      (
        await request('PATCH', `/sessions/${s.id}/sets/${set.id}`, {
          ...d,
          rir: 11,
          revision: 1,
        })
      ).statusCode,
    ).toBe(400);
  });
  test('substituição e edição do modelo preservam a sessão iniciada', async () => {
    const e = p.workouts[0].exercises[0];
    const replacement = p.workouts[1].exercises[0];
    expect(
      (
        await request(
          'PATCH',
          `/workouts/${p.workouts[0].id}/exercises/${e.id}`,
          { ...body(e), exerciseId: replacement.exerciseId, targetSets: 4 },
        )
      ).statusCode,
    ).toBe(200);
    const existing = (
      await request('GET', `/sessions/${s.id}`)
    ).json<Session>();
    expect(existing.exercises[0].exerciseNameSnapshot).toBe(e.exercise.name);
    expect(existing.exercises[0].prescribedSetsSnapshot).toBe(2);
  });
  test('adiciona, reordena e remove exercício sem perder histórico', async () => {
    const w = p.workouts[0];
    const r = await request(
      'POST',
      `/workouts/${w.id}/exercises`,
      body(w.exercises[1]),
    );
    expect(r.statusCode).toBe(201);
    const updated = (await request('GET', `/workouts/${w.id}`)).json<Workout>();
    const ids = updated.exercises.map((e) => e.id).reverse();
    const ordered = await request('PATCH', `/workouts/${w.id}/reorder`, {
      ids,
    });
    expect(ordered.statusCode).toBe(200);
    expect(ordered.json<Workout>().exercises[0].id).toBe(ids[0]);
    expect(
      (
        await request('PATCH', `/workouts/${w.id}/reorder`, {
          ids: [ids[0], ids[0]],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await request('DELETE', `/workouts/${w.id}/exercises/${r.json().id}`))
        .statusCode,
    ).toBe(200);
    expect(
      (await request('GET', `/sessions/${s.id}`)).json<Session>().exercises,
    ).toHaveLength(4);
  });
  test('edição futura não modifica modelo e edição de sessão não modifica ficha', async () => {
    const w = p.workouts[1];
    const e = w.exercises[0];
    expect(
      (
        await request('PATCH', `/workouts/${w.id}/exercises/${e.id}`, {
          ...body(e),
          targetSets: 5,
          scope: 'future',
        })
      ).statusCode,
    ).toBe(200);
    const updated = (await request('GET', `/workouts/${w.id}`)).json<Workout>();
    expect(updated.exercises[0].targetSets).toBe(3);
    expect(updated.exercises[0].futureOverride?.targetSets).toBe(5);
    const created = await request('POST', '/sessions', {
      workoutTemplateId: w.id,
      weekNumber: 3,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(created.statusCode).toBe(201);
    const session = created.json<Session>();
    expect(session.exercises[0].prescribedSetsSnapshot).toBe(5);
    const se = session.exercises[1];
    expect(
      (
        await request('PATCH', `/sessions/${session.id}/exercises/${se.id}`, {
          ...body(w.exercises[1]),
          targetSets: 1,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request('GET', `/workouts/${w.id}`)).json<Workout>().exercises[1]
        .targetSets,
    ).toBe(3);
  });
  test('finaliza, calcula volume e não recomenda aumento com séries incompletas', async () => {
    const r = await request('POST', `/sessions/${s.id}/complete`);
    expect(r.statusCode).toBe(200);
    s = r.json<Session>();
    expect(s.status).toBe('completed');
    expect(s.recommendations[0].reason).toContain('incompletas');
    expect(
      (await request('POST', `/sessions/${s.id}/complete`)).statusCode,
    ).toBe(200);
    expect((await request('GET', '/analytics/dashboard')).json().volume).toBe(
      400,
    );
    expect(
      (await request('PATCH', `/sessions/${s.id}`, { status: 'active' }))
        .statusCode,
    ).toBe(409);
  });
  test('corrige resultados com auditoria e recalcula volume/recomendações', async () => {
    const set = s.exercises[0].sets.find((a) => a.completed)!;
    const r = await request('PATCH', `/sessions/${s.id}/sets/${set.id}`, {
      weight: 42,
      actualReps: 9,
      rir: 1,
      completed: true,
      weightBasis: 'total',
      revision: set.revision,
      notes: 'Correção',
    });
    expect(r.statusCode).toBe(200);
    expect(r.json<ExerciseSet>().revision).toBe(2);
    expect((await request('GET', `/audit/${set.id}`)).json().length).toBe(2);
    expect((await request('GET', '/analytics/dashboard')).json().volume).toBe(
      378,
    );
  });
  test('deload, mudanças de periodização e histórico preservado', async () => {
    const w = p.workouts.find((w) => w.focus === 'B')!;
    const r = await request('POST', '/sessions', {
      workoutTemplateId: w.id,
      weekNumber: 8,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(r.statusCode).toBe(201);
    const d = r.json<Session>();
    expect(d.isDeloadSnapshot).toBe(true);
    expect(d.exercises[0].prescribedSetsSnapshot).toBe(1);
    expect(d.exercises[0].targetRirMinSnapshot).toBe(3);
    const weeks = p.weeks.map((w) => ({
      ...w,
      focus: w.weekNumber === 1 ? 'B' : w.focus,
    }));
    expect(
      (
        await request('PATCH', `/periodization/${p.id}`, {
          totalWeeks: 8,
          weeks,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await request('GET', `/sessions/${s.id}`)).json<Session>().focusSnapshot,
    ).toBe('A');
  });
  test('origem não autorizada é bloqueada; documentação disponível', async () => {
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/logout',
          headers: { origin: 'https://invalid.example', cookie },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/docs/json' })).statusCode,
    ).toBe(200);
  });
});
