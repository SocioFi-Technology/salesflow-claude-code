import { prisma } from '@salesflow/db'

const INTERVAL_MS = 5 * 60 * 1000 // 5 minutes

async function markOverdueTasks() {
  const now = new Date()

  // Find all tasks that are past their due date and still active
  const overdue = await prisma.task.findMany({
    where: {
      deletedAt: null,
      status:    { in: ['PENDING', 'IN_PROGRESS'] },
      dueAt:     { lt: now },
    },
    select: { id: true, title: true, assigneeId: true },
  })

  if (overdue.length === 0) return

  // Batch update status to OVERDUE
  await prisma.task.updateMany({
    where: { id: { in: overdue.map((t) => t.id) } },
    data:  { status: 'OVERDUE' },
  })

  // Create one TASK_OVERDUE notification per affected task with an assignee
  const notifications = overdue
    .filter((t) => t.assigneeId !== null)
    .map((t) => ({
      userId:    t.assigneeId!,
      type:      'TASK_OVERDUE' as const,
      title:     'Task is overdue',
      body:      t.title,
      relatedId: t.id,
    }))

  if (notifications.length > 0) {
    await prisma.notification.createMany({ data: notifications })
  }

  console.log(`[overdueTasks] Marked ${overdue.length} task(s) as OVERDUE`)
}

export function startOverdueCron(): NodeJS.Timeout {
  // Run once immediately on startup, then every INTERVAL_MS
  void markOverdueTasks()
  return setInterval(() => { void markOverdueTasks() }, INTERVAL_MS)
}
