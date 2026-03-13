-- S17: Performance indexes for high-frequency query patterns
-- Composite indexes on the most common filter/sort combinations

-- Leads: filter by assignee + status, soft-delete guard
CREATE INDEX IF NOT EXISTS "Lead_assignedToId_status_deletedAt_idx"
  ON "Lead" ("assignedToId", "status", "deletedAt");

-- Leads: search/sort by score (hot leads widget, scoring leaderboard)
CREATE INDEX IF NOT EXISTS "Lead_score_deletedAt_idx"
  ON "Lead" ("score" DESC, "deletedAt");

-- Deals: filter by stage (kanban columns), soft-delete guard
CREATE INDEX IF NOT EXISTS "Deal_stageId_deletedAt_idx"
  ON "Deal" ("stageId", "deletedAt");

-- Deals: filter by owner, soft-delete guard
CREATE INDEX IF NOT EXISTS "Deal_ownerId_deletedAt_idx"
  ON "Deal" ("ownerId", "deletedAt");

-- Activities: fetch timeline for a related entity, ordered by date
CREATE INDEX IF NOT EXISTS "Activity_relatedId_relatedType_createdAt_idx"
  ON "Activity" ("relatedId", "relatedType", "createdAt" DESC);

-- Tasks: filter by assignee + status, for Tasks page "My Tasks" view
CREATE INDEX IF NOT EXISTS "Task_assigneeId_status_dueAt_idx"
  ON "Task" ("assigneeId", "status", "dueAt");

-- Tasks: overdue cron job — find PENDING tasks past dueAt
CREATE INDEX IF NOT EXISTS "Task_status_dueAt_idx"
  ON "Task" ("status", "dueAt")
  WHERE "dueAt" IS NOT NULL;

-- Notifications: user inbox (unread first)
CREATE INDEX IF NOT EXISTS "Notification_userId_readAt_createdAt_idx"
  ON "Notification" ("userId", "readAt", "createdAt" DESC);
