import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  cardioEnergy,
  nutritionTotals,
  originalCardio,
  shiftDate,
  strengthEnergy,
  weekStart,
  wellnessDate,
} from '@ht/shared/wellness';
import { prisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import { fail } from './errors.js';
import {
  actualSchema,
  dateKey,
  mealSchema,
  planSchema,
  settingsSchema,
  waterSchema,
} from './wellness-schemas.js';
import { analyzeMeal, openKey, sealKey, testGroq } from './groq.js';

const idParams = z.object({ id: z.string().min(1).max(100) });
const nullableJson = <T extends Prisma.InputJsonValue>(value: T | null) =>
  value ?? Prisma.DbNull;
export async function defaultPlan(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const protocol = await tx.cardioProtocol.findFirst({
    where: { userId, isDefault: true },
  });
  return protocol ? planSchema.parse(protocol.plan) : originalCardio;
}
export async function offerCardio(
  tx: Prisma.TransactionClient,
  userId: string,
  workoutId: string,
  completedAt: Date,
) {
  await tx.cardioSession.create({
    data: {
      userId,
      workoutId,
      date: wellnessDate(completedAt),
      plan: await defaultPlan(tx, userId),
    },
  });
}

export async function wellnessRoutes(app: FastifyInstance) {
  app.get('/cardio', async (req) => {
    const userId = req.userId;
    const today = wellnessDate();
    const [protocols, pending, recent, week] = await Promise.all([
      prisma.cardioProtocol.findMany({
        where: { userId },
        orderBy: { id: 'asc' },
      }),
      prisma.cardioSession.findMany({
        where: { userId, status: 'pending' },
        orderBy: { date: 'desc' },
      }),
      prisma.cardioSession.findMany({
        where: { userId, status: { in: ['completed', 'skipped'] } },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      prisma.cardioSession.findMany({
        where: {
          userId,
          status: 'completed',
          date: { gte: weekStart(today), lte: today },
        },
      }),
    ]);
    return {
      protocols,
      sessions: [...pending, ...recent],
      defaultPlan: protocols.find((p) => p.isDefault)?.plan ?? originalCardio,
      weeklySeconds: week.reduce(
        (sum, session) => sum + actualSchema.parse(session.actual).seconds,
        0,
      ),
      weeklyCount: week.length,
    };
  });
  app.get('/sessions/:id/cardio', async (req) => {
    const { id } = idParams.parse(req.params);
    return prisma.cardioSession.findFirst({
      where: { userId: req.userId, workoutId: id },
    });
  });
  app.post('/cardio/protocols', async (req) => {
    const plan = planSchema.parse(req.body);
    return prisma.cardioProtocol.create({ data: { userId: req.userId, plan } });
  });
  app.patch('/cardio/protocols/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    const plan = planSchema.parse(req.body);
    return prisma.cardioProtocol.update({
      where: { id, userId: req.userId },
      data: { plan },
    });
  });
  app.post('/cardio/default', async (req) => {
    const { id } = z
      .object({ id: idParams.shape.id.nullable() })
      .parse(req.body);
    const userId = req.userId;
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'cardio-default:' + userId}))::text`;
      await tx.cardioProtocol.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
      if (id)
        await tx.cardioProtocol.update({
          where: { id, userId },
          data: { isDefault: true },
        });
      return { ok: true };
    });
  });
  app.post('/cardio/sessions', async (req) => {
    const { protocolId, id } = z
      .object({ protocolId: idParams.shape.id.nullable(), id: z.uuid() })
      .parse(req.body);
    const userId = req.userId;
    await prisma.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))::text`;
    const existing = await prisma.cardioSession.findFirst({
      where: { id, userId },
    });
    if (existing) return existing;
    const plan = protocolId
      ? planSchema.parse(
          (
            await prisma.cardioProtocol.findUniqueOrThrow({
              where: { id: protocolId, userId },
            })
          ).plan,
        )
      : await defaultPlan(prisma, userId);
    return prisma.cardioSession.create({
      data: { id, userId, date: wellnessDate(), plan },
    });
  });
  app.patch('/cardio/sessions/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    const data = z
      .discriminatedUnion('status', [
        z.object({ status: z.literal('skipped') }),
        z.object({ status: z.literal('completed'), actual: actualSchema }),
      ])
      .parse(req.body);
    const where = { id, userId: req.userId };
    const changed = await prisma.cardioSession.updateMany({
      where: { ...where, status: 'pending' },
      data,
    });
    const current = await prisma.cardioSession.findUniqueOrThrow({ where });
    if (!changed.count && current.status !== data.status)
      return fail(409, 'Cardio já encerrado.');
    return current;
  });
  app.get('/wellness/settings', async (req) => {
    const row = await prisma.physicalProfile.findUnique({
      where: { userId: req.userId },
    });
    return { profile: row?.profile ?? {}, goals: row?.goals ?? {} };
  });
  app.patch('/wellness/settings', async (req) => {
    const data = settingsSchema.parse(req.body);
    const userId = req.userId;
    return prisma.physicalProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
      select: { profile: true, goals: true },
    });
  });
  app.get('/wellness/log', async (req) => {
    const { date } = z.object({ date: dateKey }).parse(req.query);
    const where = {
      userId: req.userId,
      date: {
        gte: shiftDate(weekStart(date), -7),
        lte: shiftDate(weekStart(date), 6),
      },
    };
    const [meals, water] = await Promise.all([
      prisma.meal.findMany({
        where,
        orderBy: [{ date: 'desc' }, { time: 'asc' }],
      }),
      prisma.waterIntake.findMany({
        where,
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      }),
    ]);
    return { meals, water };
  });
  app.post('/meals', async (req) => {
    const { estimate, ...data } = mealSchema.parse(req.body);
    return prisma.meal.create({
      data: { ...data, estimate: nullableJson(estimate), userId: req.userId },
    });
  });
  app.patch('/meals/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    const { estimate, ...data } = mealSchema.parse(req.body);
    return prisma.meal.update({
      where: { id, userId: req.userId },
      data: { ...data, estimate: nullableJson(estimate) },
    });
  });
  app.delete('/meals/:id', async (req, reply) => {
    const { id } = idParams.parse(req.params);
    await prisma.meal.delete({ where: { id, userId: req.userId } });
    return reply.code(204).send();
  });
  app.post('/water', async (req) =>
    prisma.waterIntake.create({
      data: { ...waterSchema.parse(req.body), userId: req.userId },
    }),
  );
  app.patch('/water/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    return prisma.waterIntake.update({
      where: { id, userId: req.userId },
      data: waterSchema.parse(req.body),
    });
  });
  app.delete('/water/:id', async (req, reply) => {
    const { id } = idParams.parse(req.params);
    await prisma.waterIntake.delete({ where: { id, userId: req.userId } });
    return reply.code(204).send();
  });
  app.get('/wellness/summary', async (req) => {
    const { date } = z.object({ date: dateKey }).parse(req.query);
    const start = weekStart(date);
    const end = shiftDate(start, 6);
    const userId = req.userId;
    const byDate = { userId, date: { gte: start, lte: end } };
    const [profile, workouts, cardio, meals, water, pending] =
      await Promise.all([
        prisma.physicalProfile.findUnique({ where: { userId } }),
        prisma.workoutSession.findMany({
          where: {
            userId,
            status: 'completed',
            completedAt: {
              gte: new Date(shiftDate(start, -1)),
              lt: new Date(shiftDate(end, 2)),
            },
          },
          select: {
            startedAt: true,
            completedAt: true,
            strengthDurationMinutes: true,
          },
        }),
        prisma.cardioSession.findMany({
          where: { ...byDate, status: 'completed' },
        }),
        prisma.meal.findMany({ where: byDate }),
        prisma.waterIntake.findMany({ where: byDate }),
        prisma.cardioSession.count({ where: { userId, status: 'pending' } }),
      ]);
    const weight = settingsSchema.shape.profile.parse(
      profile?.profile ?? {},
    ).weight;
    return {
      pending,
      weeklySeconds: cardio.reduce(
        (sum, row) => sum + actualSchema.parse(row.actual).seconds,
        0,
      ),
      days: Array.from({ length: 7 }, (_, index) => {
        const day = shiftDate(start, index);
        const strength = workouts
          .filter(
            (row) => row.completedAt && wellnessDate(row.completedAt) === day,
          )
          .flatMap(
            (row) =>
              strengthEnergy(
                weight,
                row.strengthDurationMinutes ??
                  (row.completedAt!.getTime() - row.startedAt.getTime()) /
                    60000,
              ) ?? [],
          );
        const aerobic = cardio
          .filter((row) => row.date === day)
          .flatMap(
            (row) =>
              cardioEnergy(weight, {
                ...row,
                status: 'completed',
                plan: planSchema.parse(row.plan),
                actual: actualSchema.parse(row.actual),
              }) ?? [],
          );
        const dailyMeals = meals.filter((row) => row.date === day);
        const totals = nutritionTotals(
          dailyMeals.map((row) => ({ ...row, ...mealSchema.parse(row) })),
        );
        return {
          date: day,
          ...totals,
          meals: dailyMeals.length,
          water: water
            .filter((row) => row.date === day)
            .reduce((sum, row) => sum + row.ml, 0),
          strength: strength.length
            ? strength.reduce(
                (sum, value) => ({
                  min: sum.min + value.min,
                  max: sum.max + value.max,
                }),
                { min: 0, max: 0 },
              )
            : null,
          cardio: aerobic.length
            ? aerobic.reduce((sum, value) => sum + value, 0)
            : null,
        };
      }),
    };
  });

  app.get('/ai/groq', async (req) => ({
    configured: Boolean(
      await prisma.aIProviderSettings.findUnique({
        where: { userId: req.userId },
        select: { userId: true },
      }),
    ),
  }));
  app.patch('/ai/groq', async (req) => {
    const { key } = z
      .object({
        key: z
          .string()
          .trim()
          .regex(
            /^gsk_[A-Za-z0-9_-]{12,240}$/,
            'Formato de chave Groq inválido.',
          ),
      })
      .parse(req.body);
    const userId = req.userId;
    const encryptedKey = sealKey(key, userId);
    await prisma.aIProviderSettings.upsert({
      where: { userId },
      create: { userId, encryptedKey },
      update: { encryptedKey },
    });
    return { configured: true };
  });
  app.delete('/ai/groq', async (req) => {
    await prisma.aIProviderSettings.deleteMany({
      where: { userId: req.userId },
    });
    return { configured: false };
  });
  const aiLimit = {
    config: {
      rateLimit: {
        max: 8,
        timeWindow: '1 minute',
        hook: 'preHandler' as const,
        keyGenerator: (req: import('fastify').FastifyRequest) =>
          req.identity?.id ?? req.ip,
      },
    },
  };
  async function keyFor(userId: string) {
    const row = await prisma.aIProviderSettings.findUnique({
      where: { userId },
    });
    if (!row) return fail(422, 'Cadastre sua chave Groq em Configurações.');
    return openKey(row.encryptedKey, userId);
  }
  app.post('/ai/groq/test', aiLimit, async (req) =>
    testGroq(await keyFor(req.userId)),
  );
  app.post('/ai/groq/analyze', aiLimit, async (req) => {
    const { description } = z
      .object({ description: z.string().trim().min(5).max(2000) })
      .parse(req.body);
    return analyzeMeal(await keyFor(req.userId), description);
  });
}
