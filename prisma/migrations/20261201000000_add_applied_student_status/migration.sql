-- CreateEnum
DO $$
BEGIN
    CREATE TYPE "AppliedStudentStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "AppliedStudents"
    ADD COLUMN IF NOT EXISTS "authorizedStatus" "AppliedStudentStatus" NOT NULL DEFAULT 'PENDING';

-- Backfill existing rows
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'AppliedStudents'
          AND column_name = 'authorized'
    ) THEN
        UPDATE "AppliedStudents"
        SET "authorizedStatus" = CASE
            WHEN "authorized" = true THEN 'APPROVED'::"AppliedStudentStatus"
            WHEN "rejectionReason" IS NOT NULL OR "rejectedAt" IS NOT NULL THEN 'DECLINED'::"AppliedStudentStatus"
            ELSE 'PENDING'::"AppliedStudentStatus"
        END;

        EXECUTE 'ALTER TABLE "AppliedStudents" DROP COLUMN "authorized"';
    END IF;
END $$;

-- DropIndex
DROP INDEX IF EXISTS "AppliedStudents_authorized_idx";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AppliedStudents_authorizedStatus_idx"
    ON "AppliedStudents"("authorizedStatus");
