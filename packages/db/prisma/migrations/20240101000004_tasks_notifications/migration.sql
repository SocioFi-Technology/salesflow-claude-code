-- Add OVERDUE to TaskStatus enum
ALTER TYPE "TaskStatus" ADD VALUE IF NOT EXISTS 'OVERDUE';

-- Add TASK_COMPLETED to ActivityType enum
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TASK_COMPLETED';

-- Add completedAt to Task
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);

-- Add status index to Task
CREATE INDEX IF NOT EXISTS "Task_status_idx" ON "Task"("status");

-- Create NotificationType enum
DO $$ BEGIN
  CREATE TYPE "NotificationType" AS ENUM ('TASK_OVERDUE', 'TASK_ASSIGNED', 'TASK_COMPLETED', 'MENTION');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Create Notification table
CREATE TABLE IF NOT EXISTS "Notification" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "type"      "NotificationType" NOT NULL,
  "title"     TEXT NOT NULL,
  "body"      TEXT,
  "relatedId" TEXT,
  "read"      BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- Foreign key
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexes
CREATE INDEX IF NOT EXISTS "Notification_userId_read_idx" ON "Notification"("userId", "read");
CREATE INDEX IF NOT EXISTS "Notification_createdAt_idx"  ON "Notification"("createdAt");
