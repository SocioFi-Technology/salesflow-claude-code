export interface Deal {
  id: string
  title: string
  value: number
  currency: string
  probability: number   // 0–100
  contactId: string
  leadId?: string | null
  accountId?: string | null
  pipelineId?: string | null
  stageId?: string | null
  ownerId?: string | null
  stageEnteredAt?: string | null
  expectedCloseDate?: string | null
  closedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface Pipeline {
  id: string
  name: string
  isDefault: boolean
  createdAt: string
  updatedAt: string
  stages?: Stage[]
}

export interface Stage {
  id: string
  pipelineId: string
  name: string
  probability: number
  order: number
  color?: string | null
  slaDays?: number | null
}
