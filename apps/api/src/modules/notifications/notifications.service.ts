import { prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// listNotifications  — last 50, most recent first
// ---------------------------------------------------------------------------

export async function listNotifications(userId: string, unreadOnly = false) {
  const notifications = await prisma.notification.findMany({
    where: {
      userId,
      ...(unreadOnly && { read: false }),
    },
    orderBy: { createdAt: 'desc' },
    take:    50,
  })
  const unreadCount = await prisma.notification.count({
    where: { userId, read: false },
  })
  return { notifications, unreadCount }
}

// ---------------------------------------------------------------------------
// markAllRead
// ---------------------------------------------------------------------------

export async function markAllRead(userId: string) {
  await prisma.notification.updateMany({
    where: { userId, read: false },
    data:  { read: true },
  })
}

// ---------------------------------------------------------------------------
// markRead  — single notification
// ---------------------------------------------------------------------------

export async function markRead(id: string, userId: string) {
  await prisma.notification.updateMany({
    where: { id, userId },
    data:  { read: true },
  })
}
