ALTER TABLE "WorkoutSession"
  ADD COLUMN "strengthDurationMinutes" INTEGER
  CHECK ("strengthDurationMinutes" BETWEEN 1 AND 1440);
