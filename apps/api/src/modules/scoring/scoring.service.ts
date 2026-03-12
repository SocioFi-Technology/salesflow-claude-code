import { prisma } from '@salesflow/db'
import EventEmitter from 'node:events'

// ---------------------------------------------------------------------------
// Emitter — fire-and-forget rescoring
// ---------------------------------------------------------------------------

export const scoringEmitter = new EventEmitter()
scoringEmitter.setMaxListeners(50)

scoringEmitter.on('score:lead', (leadId: string) => {
  void rescoreLeadAsync(leadId)
})

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ScoreBreakdown {
  profile:    number  // 0–20  (+5 per: phone, title, company, linkedinUrl)
  engagement: number  // 0–35  (activity count last 30 days)
  recency:    number  // 0–25  (days since last activity, decaying)
  pipeline:   number  // 0–20  (stage probability × 0.2)
  total:      number  // 0–100
}

// ---------------------------------------------------------------------------
// calculateLeadScore
// ---------------------------------------------------------------------------

export async function calculateLeadScore(leadId: string): Promise<ScoreBreakdown> {
  const now          = new Date()
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const [lead, actCount, lastActivity, bestDeal] = await Promise.all([
    prisma.lead.findFirst({
      where:  { id: leadId, deletedAt: null },
      select: { phone: true, jobTitle: true, company: true, customFields: true },
    }),
    // Engagement: activity count in last 30 days
    prisma.activity.count({
      where: {
        relatedId:   leadId,
        relatedType: 'LEAD',
        deletedAt:   null,
        createdAt:   { gte: thirtyDaysAgo },
      },
    }),
    // Recency: most recent activity (any time)
    prisma.activity.findFirst({
      where:   { relatedId: leadId, relatedType: 'LEAD', deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select:  { createdAt: true },
    }),
    // Pipeline: highest-probability open deal linked to this lead
    prisma.deal.findFirst({
      where:   { leadId, deletedAt: null, closedAt: null, stageId: { not: null } },
      select:  { stage: { select: { probability: true } } },
      orderBy: { stageEnteredAt: 'desc' },
    }),
  ])

  if (!lead) return { profile: 0, engagement: 0, recency: 0, pipeline: 0, total: 0 }

  // ── 1. Profile completeness (max 20 pts) ───────────────────────────────────
  let profile = 0
  if (lead.phone)                                           profile += 5
  if (lead.jobTitle)                                        profile += 5
  if (lead.company)                                         profile += 5
  const cf = lead.customFields as Record<string, unknown> | null
  if (cf?.linkedinUrl)                                      profile += 5

  // ── 2. Engagement — activity count in last 30 days (max 35 pts) ────────────
  let engagement = 0
  if (actCount >= 5)      engagement = 35
  else if (actCount >= 2) engagement = 20
  else if (actCount >= 1) engagement = 10

  // ── 3. Recency — decaying by days since last activity (max 25 pts) ─────────
  let recency = 0
  if (lastActivity) {
    const days = (now.getTime() - lastActivity.createdAt.getTime()) / (1000 * 60 * 60 * 24)
    if      (days <= 3)  recency = 25
    else if (days <= 7)  recency = 15
    else if (days <= 14) recency = 10
    else if (days <= 30) recency = 5
    // 30+ days → 0
  }

  // ── 4. Pipeline position — stage.probability × 0.2 (max 20 pts) ───────────
  let pipeline = 0
  if (bestDeal?.stage?.probability != null) {
    pipeline = Math.round(bestDeal.stage.probability * 0.2)
  }

  const total = Math.min(100, profile + engagement + recency + pipeline)
  return { profile, engagement, recency, pipeline, total }
}

// ---------------------------------------------------------------------------
// rescoreLeadAsync
// Updates lead.score + logs SCORE_CHANGE activity. Never throws — fire-and-forget.
// ---------------------------------------------------------------------------

export async function rescoreLeadAsync(leadId: string): Promise<void> {
  try {
    const breakdown = await calculateLeadScore(leadId)
    const newScore  = breakdown.total

    const current = await prisma.lead.findFirst({
      where:  { id: leadId, deletedAt: null },
      select: { id: true, score: true },
    })
    if (!current)                   return   // lead deleted
    if (current.score === newScore) return   // no change — skip write

    await prisma.$transaction([
      prisma.lead.update({
        where: { id: leadId },
        data:  { score: newScore },
      }),
      prisma.activity.create({
        data: {
          type:        'SCORE_CHANGE',
          relatedId:   leadId,
          relatedType: 'LEAD',
          metadata: {
            oldScore:  current.score,
            newScore,
            breakdown: {
              profile:    breakdown.profile,
              engagement: breakdown.engagement,
              recency:    breakdown.recency,
              pipeline:   breakdown.pipeline,
            },
          },
        },
      }),
    ])
  } catch (err) {
    console.error('[scoring] rescoreLeadAsync failed for leadId=%s', leadId, err)
  }
}
