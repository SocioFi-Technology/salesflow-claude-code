import { z } from 'zod'

export const CreateLeadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  company: z.string().max(200).optional(),
  jobTitle: z.string().max(200).optional(),
  source: z.string().max(100).optional(),
})

export const UpdateLeadSchema = CreateLeadSchema.partial().extend({
  status: z
    .enum(['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'])
    .optional(),
  score: z.number().int().min(0).max(100).optional(),
  assignedToId: z.string().uuid().optional().nullable(),
})

export type CreateLeadInput = z.infer<typeof CreateLeadSchema>
export type UpdateLeadInput = z.infer<typeof UpdateLeadSchema>
