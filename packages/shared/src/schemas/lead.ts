import { z } from 'zod'

const LeadSourceEnum = z.enum([
  'WEBSITE',
  'COLD_OUTREACH',
  'REFERRAL',
  'SOCIAL_MEDIA',
  'EVENT',
  'PAID_AD',
  'PARTNER',
  'OTHER',
])

const LeadStatusEnum = z.enum([
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'UNQUALIFIED',
  'CONVERTED',
])

export const CreateLeadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  company: z.string().max(200).optional(),
  jobTitle: z.string().max(200).optional(),
  source: LeadSourceEnum.optional(),
  customFields: z.record(z.unknown()).optional(),
})

export const UpdateLeadSchema = CreateLeadSchema.partial().extend({
  status: LeadStatusEnum.optional(),
  score: z.number().int().min(0).max(100).optional(),
  assignedToId: z.string().optional().nullable(),
})

export type CreateLeadInput = z.infer<typeof CreateLeadSchema>
export type UpdateLeadInput = z.infer<typeof UpdateLeadSchema>
