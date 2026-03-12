import { prisma, Prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Selects
// ---------------------------------------------------------------------------

const STAGE_SELECT = {
  id:          true,
  name:        true,
  probability: true,
  order:       true,
  color:       true,
  slaDays:     true,
  archivedAt:  true,
} satisfies Prisma.StageSelect

const PIPELINE_SELECT = {
  id:        true,
  name:      true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
  stages: {
    select:  STAGE_SELECT,
    orderBy: { order: 'asc' as const },
  },
  _count: {
    select: { deals: { where: { deletedAt: null } } },
  },
} satisfies Prisma.PipelineSelect

// ---------------------------------------------------------------------------
// listPipelines
// ---------------------------------------------------------------------------

export async function listPipelines() {
  return prisma.pipeline.findMany({
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    select:  PIPELINE_SELECT,
  })
}

// ---------------------------------------------------------------------------
// createPipeline
// ---------------------------------------------------------------------------

export async function createPipeline(data: {
  name: string
  isDefault?: boolean
  stages?: Array<{
    name: string
    probability: number
    order: number
    color?: string | null
    slaDays?: number | null
  }>
}) {
  const { name, isDefault = false, stages = [] } = data

  // If this pipeline is flagged as default, unset existing default first
  if (isDefault) {
    await prisma.pipeline.updateMany({
      where: { isDefault: true },
      data:  { isDefault: false },
    })
  }

  return prisma.pipeline.create({
    data: {
      name,
      isDefault,
      stages: {
        create: stages.map((s) => ({
          name:        s.name,
          probability: s.probability,
          order:       s.order,
          color:       s.color ?? null,
          slaDays:     s.slaDays ?? null,
        })),
      },
    },
    select: PIPELINE_SELECT,
  })
}

// ---------------------------------------------------------------------------
// reorderStages
// ---------------------------------------------------------------------------

export async function reorderStages(
  pipelineId: string,
  stages: Array<{ id: string; order: number }>,
) {
  // Validate pipeline exists
  const pipeline = await prisma.pipeline.findUnique({
    where:  { id: pipelineId },
    select: { id: true, stages: { select: { id: true } } },
  })
  if (!pipeline) throw serviceError(404, 'Pipeline not found')

  const validIds = new Set(pipeline.stages.map((s) => s.id))
  for (const s of stages) {
    if (!validIds.has(s.id)) {
      throw serviceError(400, `Stage ${s.id} does not belong to this pipeline`)
    }
  }

  // Update all stages in parallel
  await Promise.all(
    stages.map((s) =>
      prisma.stage.update({
        where: { id: s.id },
        data:  { order: s.order },
      }),
    ),
  )

  // Return updated pipeline
  return prisma.pipeline.findUnique({
    where:  { id: pipelineId },
    select: PIPELINE_SELECT,
  })
}

// ---------------------------------------------------------------------------
// createStage
// ---------------------------------------------------------------------------

export async function createStage(
  pipelineId: string,
  data: {
    name:        string
    probability: number
    order:       number
    color?:      string | null
    slaDays?:    number | null
  },
) {
  const pipeline = await prisma.pipeline.findUnique({
    where:  { id: pipelineId },
    select: { id: true },
  })
  if (!pipeline) throw serviceError(404, 'Pipeline not found')

  return prisma.stage.create({
    data: {
      pipelineId,
      name:        data.name,
      probability: data.probability,
      order:       data.order,
      color:       data.color   ?? null,
      slaDays:     data.slaDays ?? null,
    },
    select: STAGE_SELECT,
  })
}

// ---------------------------------------------------------------------------
// updateStage
// ---------------------------------------------------------------------------

export async function updateStage(
  pipelineId: string,
  stageId:    string,
  data: {
    name?:        string
    probability?: number
    order?:       number
    color?:       string | null
    slaDays?:     number | null
  },
) {
  const stage = await prisma.stage.findFirst({
    where:  { id: stageId, pipelineId },
    select: { id: true },
  })
  if (!stage) throw serviceError(404, 'Stage not found')

  return prisma.stage.update({
    where:  { id: stageId },
    data:   {
      ...(data.name        !== undefined && { name:        data.name }),
      ...(data.probability !== undefined && { probability: data.probability }),
      ...(data.order       !== undefined && { order:       data.order }),
      ...(data.color       !== undefined && { color:       data.color }),
      ...(data.slaDays     !== undefined && { slaDays:     data.slaDays }),
    },
    select: STAGE_SELECT,
  })
}

// ---------------------------------------------------------------------------
// archiveStage  (soft-archive — preserves FK refs from existing deals)
// ---------------------------------------------------------------------------

export async function archiveStage(pipelineId: string, stageId: string) {
  const stage = await prisma.stage.findFirst({
    where:  { id: stageId, pipelineId },
    select: { id: true },
  })
  if (!stage) throw serviceError(404, 'Stage not found')

  return prisma.stage.update({
    where:  { id: stageId },
    data:   { archivedAt: new Date() },
    select: STAGE_SELECT,
  })
}
