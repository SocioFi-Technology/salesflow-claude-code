export type DealStage =
  | 'PROSPECTING'
  | 'QUALIFICATION'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'CLOSED_WON'
  | 'CLOSED_LOST'

export interface Deal {
  id: string
  title: string
  value: number
  currency: string
  stage: DealStage
  probability: number   // 0–100
  leadId?: string | null
  accountId?: string | null
  assignedToId?: string | null
  expectedCloseDate?: string | null
  closedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}
