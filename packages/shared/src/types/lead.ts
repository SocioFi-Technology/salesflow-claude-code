export type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'QUALIFIED'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST'

export type LeadTemperature = 'HOT' | 'WARM' | 'COLD'

export interface Lead {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string | null
  company?: string | null
  jobTitle?: string | null
  source?: string | null
  status: LeadStatus
  score: number           // 0–100
  temperature: LeadTemperature
  assignedToId?: string | null
  accountId?: string | null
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
