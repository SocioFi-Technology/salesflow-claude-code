import { prisma, Prisma } from '@salesflow/db'
import type { TaskStatus, TaskPriority, TaskRecurrence, RelatedType } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListTasksParams {
  userId:      string
  role:        string
  assigneeId?: string
  relatedId?:  string
  relatedType?: RelatedType
  status?:     TaskStatus
  priority?:   TaskPriority
  page?:       number
  limit?:      number
}

export interface CreateTaskInput {
  title:       string
  description?: string | null
  priority?:   TaskPriority
  recurrence?: TaskRecurrence
  dueAt?:      string | null
  relatedId?:  string | null
  relatedType?: RelatedType | null
  assigneeId?: string | null
}

export interface UpdateTaskInput {
  title?:       string
  description?: string | null
  priority?:    TaskPriority
  status?:      TaskStatus
  recurrence?:  TaskRecurrence
  dueAt?:       string | null
  relatedId?:   string | null
  relatedType?: RelatedType | null
  assigneeId?:  string | null
}

const TASK_SELECT = {
  id:          true,
  title:       true,
  description: true,
  priority:    true,
  status:      true,
  recurrence:  true,
  dueAt:       true,
  completedAt: true,
  relatedId:   true,
  relatedType: true,
  assigneeId:  true,
  creatorId:   true,
  createdAt:   true,
  updatedAt:   true,
  assignee: { select: { id: true, firstName: true, lastName: true } },
  creator:  { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.TaskSelect

// ---------------------------------------------------------------------------
// listTasks
// ---------------------------------------------------------------------------

export async function listTasks(params: ListTasksParams) {
  const {
    userId,
    role,
    relatedId,
    relatedType,
    status,
    priority,
    page  = 1,
    limit = 50,
  } = params

  // REPs only see tasks assigned to them; others can filter by assigneeId or see all
  const scopedAssigneeId =
    role === 'REP' ? userId : (params.assigneeId ?? undefined)

  const where: Prisma.TaskWhereInput = {
    deletedAt: null,
    ...(scopedAssigneeId && { assigneeId: scopedAssigneeId }),
    ...(relatedId        && { relatedId }),
    ...(relatedType      && { relatedType }),
    ...(status           && { status }),
    ...(priority         && { priority }),
  }

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where,
      select:  TASK_SELECT,
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      skip:    (page - 1) * limit,
      take:    limit,
    }),
    prisma.task.count({ where }),
  ])

  return { tasks, total, page, limit }
}

// ---------------------------------------------------------------------------
// createTask
// ---------------------------------------------------------------------------

export async function createTask(input: CreateTaskInput, creatorId: string) {
  const task = await prisma.task.create({
    data: {
      title:       input.title,
      description: input.description ?? null,
      priority:    input.priority    ?? 'MEDIUM',
      recurrence:  input.recurrence  ?? 'NONE',
      dueAt:       input.dueAt ? new Date(input.dueAt) : null,
      relatedId:   input.relatedId   ?? null,
      relatedType: input.relatedType ?? null,
      assigneeId:  input.assigneeId  ?? creatorId,
      creatorId,
    },
    select: TASK_SELECT,
  })

  // Create TASK_ASSIGNED notification for the assignee (if not self-assigned)
  const assigneeId = task.assigneeId
  if (assigneeId && assigneeId !== creatorId) {
    await prisma.notification.create({
      data: {
        userId:    assigneeId,
        type:      'TASK_ASSIGNED',
        title:     'New task assigned to you',
        body:      task.title,
        relatedId: task.id,
      },
    })
  }

  return task
}

// ---------------------------------------------------------------------------
// updateTask
// ---------------------------------------------------------------------------

export async function updateTask(
  id: string,
  input: UpdateTaskInput,
  requestingUser: { id: string; role: string },
) {
  const existing = await prisma.task.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true, assigneeId: true, creatorId: true },
  })
  if (!existing) throw serviceError(404, 'Task not found')

  // REPs can only update tasks they created or are assigned to
  if (
    requestingUser.role === 'REP' &&
    existing.creatorId  !== requestingUser.id &&
    existing.assigneeId !== requestingUser.id
  ) {
    throw serviceError(403, 'Forbidden')
  }

  const task = await prisma.task.update({
    where: { id },
    data: {
      ...(input.title       !== undefined && { title:       input.title }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.priority    !== undefined && { priority:    input.priority }),
      ...(input.status      !== undefined && { status:      input.status }),
      ...(input.recurrence  !== undefined && { recurrence:  input.recurrence }),
      ...(input.dueAt       !== undefined && { dueAt:       input.dueAt ? new Date(input.dueAt) : null }),
      ...(input.relatedId   !== undefined && { relatedId:   input.relatedId }),
      ...(input.relatedType !== undefined && { relatedType: input.relatedType }),
      ...(input.assigneeId  !== undefined && { assigneeId:  input.assigneeId }),
    },
    select: TASK_SELECT,
  })

  return task
}

// ---------------------------------------------------------------------------
// completeTask
// ---------------------------------------------------------------------------

export async function completeTask(
  id: string,
  requestingUser: { id: string; role: string },
) {
  const existing = await prisma.task.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true, assigneeId: true, creatorId: true, title: true, relatedId: true, relatedType: true },
  })
  if (!existing) throw serviceError(404, 'Task not found')

  if (
    requestingUser.role === 'REP' &&
    existing.creatorId  !== requestingUser.id &&
    existing.assigneeId !== requestingUser.id
  ) {
    throw serviceError(403, 'Forbidden')
  }

  const now = new Date()

  // Update task in a transaction + auto-log TASK_COMPLETED activity
  const task = await prisma.$transaction(async (tx) => {
    const updated = await tx.task.update({
      where: { id },
      data:  { status: 'DONE', completedAt: now },
      select: TASK_SELECT,
    })

    // Auto-log a TASK_COMPLETED activity if there's a related record
    if (existing.relatedId && existing.relatedType) {
      await tx.activity.create({
        data: {
          type:        'TASK_COMPLETED',
          relatedId:   existing.relatedId,
          relatedType: existing.relatedType,
          userId:      requestingUser.id,
          body:        `Task completed: ${existing.title}`,
          metadata:    { taskId: id },
        },
      })
    }

    return updated
  })

  return task
}

// ---------------------------------------------------------------------------
// softDeleteTask
// ---------------------------------------------------------------------------

export async function softDeleteTask(
  id: string,
  requestingUser: { id: string; role: string },
) {
  const existing = await prisma.task.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true, assigneeId: true, creatorId: true },
  })
  if (!existing) throw serviceError(404, 'Task not found')

  if (
    requestingUser.role === 'REP' &&
    existing.creatorId  !== requestingUser.id &&
    existing.assigneeId !== requestingUser.id
  ) {
    throw serviceError(403, 'Forbidden')
  }

  await prisma.task.update({
    where: { id },
    data:  { deletedAt: new Date() },
  })
}
