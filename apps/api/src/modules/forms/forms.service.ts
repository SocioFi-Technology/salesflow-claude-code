import { prisma, Prisma } from '@salesflow/db'
import { z } from 'zod'
import { getRoundRobinAssignee } from '../leads/leads.service.js'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const FormFieldSchema = z.object({
  name: z.enum(['firstName', 'lastName', 'email', 'phone', 'company', 'jobTitle']),
  label: z.string().min(1).max(100),
  type: z.enum(['text', 'email', 'tel']),
  required: z.boolean(),
})

export type FormField = z.infer<typeof FormFieldSchema>

export const DEFAULT_FIELDS: FormField[] = [
  { name: 'firstName', label: 'First Name', type: 'text', required: true },
  { name: 'lastName', label: 'Last Name', type: 'text', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'company', label: 'Company', type: 'text', required: false },
  { name: 'phone', label: 'Phone', type: 'tel', required: false },
]

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

export async function listForms() {
  return prisma.form.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      title: true,
      fields: true,
      isActive: true,
      redirectUrl: true,
      assignToId: true,
      assignTo: { select: { id: true, firstName: true, lastName: true } },
      createdAt: true,
    },
  })
}

export async function createForm(data: {
  title: string
  fields?: FormField[]
  redirectUrl?: string | null
  assignToId?: string | null
}) {
  return prisma.form.create({
    data: {
      title: data.title.trim(),
      fields: (data.fields ?? DEFAULT_FIELDS) as unknown as Prisma.InputJsonValue,
      redirectUrl: data.redirectUrl ?? null,
      assignToId: data.assignToId ?? null,
    },
  })
}

export async function getFormById(id: string) {
  const form = await prisma.form.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      title: true,
      fields: true,
      isActive: true,
      redirectUrl: true,
      assignToId: true,
      assignTo: { select: { id: true, firstName: true, lastName: true } },
      createdAt: true,
      updatedAt: true,
    },
  })
  if (!form) throw serviceError(404, 'Form not found')
  return form
}

export async function getPublicForm(id: string) {
  const form = await prisma.form.findFirst({
    where: { id, deletedAt: null, isActive: true },
    select: { id: true, title: true, fields: true, redirectUrl: true, assignToId: true },
  })
  if (!form) throw serviceError(404, 'Form not found or inactive')
  return form
}

export async function updateForm(
  id: string,
  data: Partial<{
    title: string
    fields: FormField[]
    redirectUrl: string | null
    isActive: boolean
    assignToId: string | null
  }>,
) {
  const existing = await prisma.form.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Form not found')

  const updateData: Prisma.FormUpdateInput = {}
  if (data.title !== undefined) updateData.title = data.title.trim()
  if (data.fields !== undefined) updateData.fields = data.fields as unknown as Prisma.InputJsonValue
  if (data.redirectUrl !== undefined) updateData.redirectUrl = data.redirectUrl
  if (data.isActive !== undefined) updateData.isActive = data.isActive
  if (data.assignToId !== undefined) updateData.assignTo = data.assignToId
    ? { connect: { id: data.assignToId } }
    : { disconnect: true }

  return prisma.form.update({ where: { id }, data: updateData })
}

export async function deleteForm(id: string) {
  const existing = await prisma.form.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Form not found')
  await prisma.form.update({ where: { id }, data: { deletedAt: new Date() } })
}

// ---------------------------------------------------------------------------
// Public submit — creates a Lead from form submission data
// ---------------------------------------------------------------------------

const SubmitBodySchema = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email('Invalid email address'),
  phone: z.string().max(30).optional(),
  company: z.string().max(200).optional(),
  jobTitle: z.string().max(200).optional(),
})

export async function submitForm(
  formId: string,
  rawBody: Record<string, unknown>,
) {
  const form = await getPublicForm(formId)
  const fields = form.fields as unknown as FormField[]

  // Validate required fields per form config
  for (const field of fields) {
    if (field.required && !String(rawBody[field.name] ?? '').trim()) {
      throw serviceError(400, `${field.label} is required`)
    }
  }

  // Schema-validate + sanitize body
  const parsed = SubmitBodySchema.safeParse(rawBody)
  if (!parsed.success) {
    throw serviceError(400, parsed.error.errors[0]?.message ?? 'Invalid submission')
  }

  const { email, phone, company, jobTitle } = parsed.data
  const firstName = parsed.data.firstName?.trim() || 'Unknown'
  const lastName = parsed.data.lastName?.trim() || 'Unknown'

  const assignedToId = form.assignToId ?? (await getRoundRobinAssignee())

  const lead = await prisma.lead.create({
    data: {
      firstName,
      lastName,
      email: email.trim(),
      phone: phone?.trim() || null,
      company: company?.trim() || null,
      jobTitle: jobTitle?.trim() || null,
      source: 'WEBSITE',
      assignedToId,
    },
    select: { id: true },
  })

  return { leadId: lead.id, redirectUrl: form.redirectUrl ?? null }
}
