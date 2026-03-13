import { prisma } from '@salesflow/db'
import crypto from 'node:crypto'
import { scoringEmitter } from '../scoring/scoring.service.js'

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Settings CRUD
// ---------------------------------------------------------------------------

export async function getSetting(key: string): Promise<unknown> {
  const row = await prisma.settings.findUnique({ where: { key } })
  return row?.value ?? null
}

export async function upsertSetting(key: string, value: unknown): Promise<void> {
  await prisma.settings.upsert({
    where:  { key },
    update: { value: value as never },
    create: { id: crypto.randomUUID(), key, value: value as never },
  })
}

// ---------------------------------------------------------------------------
// Lead Sources
// ---------------------------------------------------------------------------

export async function getLeadSources(): Promise<string[]> {
  const val = await getSetting('lead_sources')
  if (Array.isArray(val)) return val as string[]
  // Default built-in sources
  return ['WEBSITE', 'COLD_OUTREACH', 'REFERRAL', 'SOCIAL_MEDIA', 'EVENT', 'PAID_AD', 'PARTNER', 'OTHER']
}

export async function saveLeadSources(sources: string[]): Promise<void> {
  await upsertSetting('lead_sources', sources)
}

// ---------------------------------------------------------------------------
// Scoring Weights
// ---------------------------------------------------------------------------

export interface ScoringWeights {
  profile:    number
  engagement: number
  recency:    number
  pipeline:   number
}

const DEFAULT_WEIGHTS: ScoringWeights = {
  profile:    20,
  engagement: 35,
  recency:    25,
  pipeline:   20,
}

export async function getScoringWeights(): Promise<ScoringWeights> {
  const val = await getSetting('scoring_weights')
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const w = val as Record<string, unknown>
    if (
      typeof w.profile    === 'number' &&
      typeof w.engagement === 'number' &&
      typeof w.recency    === 'number' &&
      typeof w.pipeline   === 'number'
    ) {
      return { profile: w.profile, engagement: w.engagement, recency: w.recency, pipeline: w.pipeline }
    }
  }
  return DEFAULT_WEIGHTS
}

export async function saveScoringWeights(weights: ScoringWeights): Promise<void> {
  const sum = weights.profile + weights.engagement + weights.recency + weights.pipeline
  if (sum !== 100) throw serviceError(400, `Weights must sum to 100 (got ${sum})`)
  await upsertSetting('scoring_weights', weights)

  // Trigger full rescore for all active leads (fire-and-forget)
  void rescoreAllLeads()
}

async function rescoreAllLeads(): Promise<void> {
  try {
    const leads = await prisma.lead.findMany({
      where:  { deletedAt: null },
      select: { id: true },
    })
    for (const lead of leads) {
      scoringEmitter.emit('score:lead', lead.id)
    }
  } catch (err) {
    console.error('[settings] rescoreAllLeads failed', err)
  }
}

// ---------------------------------------------------------------------------
// User management
// ---------------------------------------------------------------------------

const USER_SELECT = {
  id:          true,
  email:       true,
  firstName:   true,
  lastName:    true,
  role:        true,
  isActive:    true,
  lastLoginAt: true,
  createdAt:   true,
} as const

export async function listUsers() {
  return prisma.user.findMany({
    where:   { deletedAt: null },
    select:  USER_SELECT,
    orderBy: { createdAt: 'asc' },
  })
}

export async function updateUserRole(
  userId:       string,
  role:         string,
  requestorId:  string,
) {
  if (userId === requestorId) throw serviceError(400, 'Cannot change your own role')
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } })
  if (!user) throw serviceError(404, 'User not found')

  return prisma.user.update({
    where:  { id: userId },
    data:   { role: role as never },
    select: USER_SELECT,
  })
}

export async function deactivateUser(userId: string, requestorId: string) {
  if (userId === requestorId) throw serviceError(400, 'Cannot deactivate yourself')
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } })
  if (!user) throw serviceError(404, 'User not found')

  return prisma.user.update({
    where:  { id: userId },
    data:   { isActive: false },
    select: USER_SELECT,
  })
}

export async function reactivateUser(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } })
  if (!user) throw serviceError(404, 'User not found')

  return prisma.user.update({
    where:  { id: userId },
    data:   { isActive: true },
    select: USER_SELECT,
  })
}

// ---------------------------------------------------------------------------
// API Key management
// ---------------------------------------------------------------------------

const APIKEY_SELECT = {
  id:         true,
  name:       true,
  keyPrefix:  true,
  userId:     true,
  createdAt:  true,
  lastUsedAt: true,
  revokedAt:  true,
} as const

export async function listApiKeys(userId: string) {
  return prisma.apiKey.findMany({
    where:   { userId },
    select:  APIKEY_SELECT,
    orderBy: { createdAt: 'desc' },
  })
}

export async function createApiKey(userId: string, name: string) {
  // Generate a secure random key: prefix (8 chars) + secret (32 chars)
  const rawPrefix = crypto.randomBytes(4).toString('hex')   // 8 hex chars
  const rawSecret = crypto.randomBytes(24).toString('hex')  // 48 hex chars
  const rawKey    = `sk_${rawPrefix}_${rawSecret}`

  const keyHash = crypto
    .createHash('sha256')
    .update(rawKey)
    .digest('hex')

  const saved = await prisma.apiKey.create({
    data: {
      id:        crypto.randomUUID(),
      name,
      keyPrefix: rawPrefix,
      keyHash,
      userId,
    },
    select: APIKEY_SELECT,
  })

  // Return the plaintext key ONCE — never stored
  return { ...saved, key: rawKey }
}

export async function revokeApiKey(keyId: string, userId: string) {
  const key = await prisma.apiKey.findFirst({
    where:  { id: keyId, userId, revokedAt: null },
    select: { id: true },
  })
  if (!key) throw serviceError(404, 'API key not found')

  return prisma.apiKey.update({
    where:  { id: keyId },
    data:   { revokedAt: new Date() },
    select: APIKEY_SELECT,
  })
}
