export type LeadStatus = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'UNQUALIFIED' | 'CONVERTED'

export type LeadSource =
  | 'WEBSITE'
  | 'COLD_OUTREACH'
  | 'REFERRAL'
  | 'SOCIAL_MEDIA'
  | 'EVENT'
  | 'PAID_AD'
  | 'PARTNER'
  | 'OTHER'

export type LeadTemperature = 'HOT' | 'WARM' | 'COLD'

export interface Lead {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string | null
  company?: string | null
  jobTitle?: string | null
  source?: LeadSource | null
  status: LeadStatus
  score: number           // 0–100
  temperature: LeadTemperature
  customFields?: Record<string, unknown> | null
  assignedToId?: string | null
  accountId?: string | null
  contactId?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

/** Derive temperature from numeric score */
export function scoreToTemperature(score: number): LeadTemperature {
  if (score >= 75) return 'HOT'
  if (score >= 50) return 'WARM'
  return 'COLD'
}
