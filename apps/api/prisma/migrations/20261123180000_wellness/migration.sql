BEGIN;

-- CreateTable
CREATE TABLE "CardioProtocol" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CardioProtocol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardioSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workoutId" TEXT,
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "plan" JSONB NOT NULL,
    "actual" JSONB,

    CONSTRAINT "CardioSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "estimate" JSONB,

    CONSTRAINT "Meal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaterIntake" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "ml" INTEGER NOT NULL,

    CONSTRAINT "WaterIntake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhysicalProfile" (
    "userId" TEXT NOT NULL,
    "profile" JSONB NOT NULL DEFAULT '{}',
    "goals" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "PhysicalProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AIProviderSettings" (
    "userId" TEXT NOT NULL,
    "encryptedKey" TEXT NOT NULL,

    CONSTRAINT "AIProviderSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "CardioProtocol_userId_idx" ON "CardioProtocol"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CardioSession_workoutId_key" ON "CardioSession"("workoutId");

-- CreateIndex
CREATE INDEX "CardioSession_userId_date_idx" ON "CardioSession"("userId", "date");

-- CreateIndex
CREATE INDEX "Meal_userId_date_idx" ON "Meal"("userId", "date");

-- CreateIndex
CREATE INDEX "WaterIntake_userId_date_idx" ON "WaterIntake"("userId", "date");

-- AddForeignKey
ALTER TABLE "CardioProtocol" ADD CONSTRAINT "CardioProtocol_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardioSession" ADD CONSTRAINT "CardioSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardioSession" ADD CONSTRAINT "CardioSession_workoutId_fkey" FOREIGN KEY ("workoutId") REFERENCES "WorkoutSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meal" ADD CONSTRAINT "Meal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaterIntake" ADD CONSTRAINT "WaterIntake_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhysicalProfile" ADD CONSTRAINT "PhysicalProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIProviderSettings" ADD CONSTRAINT "AIProviderSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CardioProtocol_one_default" ON "CardioProtocol" ("userId") WHERE "isDefault";
ALTER TABLE "WaterIntake" ADD CHECK (ml BETWEEN 1 AND 10000);
ALTER TABLE "CardioSession" ADD CHECK (status IN ('pending','skipped','completed'));
ALTER TABLE "CardioSession" ADD CHECK ((status = 'completed') = (actual IS NOT NULL));
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['CardioProtocol','CardioSession','Meal','WaterIntake','PhysicalProfile','AIProviderSettings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', relation);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO ht_api', relation);
    IF relation = 'CardioSession' THEN
      EXECUTE 'CREATE POLICY wellness_owner ON public."CardioSession" FOR ALL TO ht_api
        USING ("userId" IN (SELECT id FROM public."User"))
        WITH CHECK ("userId" IN (SELECT id FROM public."User") AND
          ("workoutId" IS NULL OR EXISTS (SELECT 1 FROM public."WorkoutSession" w
            WHERE w.id = "workoutId" AND w."userId" = "CardioSession"."userId" AND w.status = ''completed'')))';
    ELSE
      EXECUTE format('CREATE POLICY wellness_owner ON public.%I FOR ALL TO ht_api USING ("userId" IN (SELECT id FROM public."User")) WITH CHECK ("userId" IN (SELECT id FROM public."User"))', relation);
    END IF;
  END LOOP;
END $$;

COMMIT;
