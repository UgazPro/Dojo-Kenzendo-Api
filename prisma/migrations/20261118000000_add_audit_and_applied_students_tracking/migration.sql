-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'AUTHORIZE', 'REJECT');

-- AlterTable AppliedStudents
ALTER TABLE "AppliedStudents" ADD COLUMN "userApplied" INTEGER;
ALTER TABLE "AppliedStudents" ADD COLUMN "userAuthorized" INTEGER;

-- Backfill para registros existentes: se asume que el alumno fue quien se postuló.
UPDATE "AppliedStudents"
SET "userApplied" = "userId"
WHERE "userApplied" IS NULL;

ALTER TABLE "AppliedStudents" ALTER COLUMN "userApplied" SET NOT NULL;

-- AlterTable Exams
ALTER TABLE "Exams" ADD COLUMN "evaluatedById" INTEGER;
ALTER TABLE "Exams" ADD COLUMN "userApplied" INTEGER;
ALTER TABLE "Exams" ADD COLUMN "userAuthorized" INTEGER;

-- CreateTable AuditLogs
CREATE TABLE "AuditLogs" (
    "id" SERIAL NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" INTEGER NOT NULL,
    "action" "AuditAction" NOT NULL,
    "userId" INTEGER,
    "description" TEXT NOT NULL DEFAULT '',
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLogs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLogs_entity_entityId_idx" ON "AuditLogs"("entity", "entityId");
CREATE INDEX "AuditLogs_userId_idx" ON "AuditLogs"("userId");
CREATE INDEX "AuditLogs_action_idx" ON "AuditLogs"("action");
CREATE INDEX "AuditLogs_createdAt_idx" ON "AuditLogs"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "AppliedStudents_userApplied_idx" ON "AppliedStudents"("userApplied");
CREATE INDEX "AppliedStudents_userAuthorized_idx" ON "AppliedStudents"("userAuthorized");
CREATE INDEX "Exams_evaluatedById_idx" ON "Exams"("evaluatedById");

-- AddForeignKey
ALTER TABLE "Exams" ADD CONSTRAINT "Exams_evaluatedById_fkey" FOREIGN KEY ("evaluatedById") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Exams" ADD CONSTRAINT "Exams_userApplied_fkey" FOREIGN KEY ("userApplied") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Exams" ADD CONSTRAINT "Exams_userAuthorized_fkey" FOREIGN KEY ("userAuthorized") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AppliedStudents" ADD CONSTRAINT "AppliedStudents_userApplied_fkey" FOREIGN KEY ("userApplied") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AppliedStudents" ADD CONSTRAINT "AppliedStudents_userAuthorized_fkey" FOREIGN KEY ("userAuthorized") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLogs" ADD CONSTRAINT "AuditLogs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
