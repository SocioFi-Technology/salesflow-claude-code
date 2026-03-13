import { prisma, Prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListContactsParams {
  page?: number
  limit?: number
  sort?: string
  order?: 'asc' | 'desc'
  search?: string
  accountId?: string
  tags?: string[]
}

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Shared select — used for list and detail
// ---------------------------------------------------------------------------

const CONTACT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  jobTitle: true,
  accountId: true,
  tags: true,
  preferredChannel: true,
  timezone: true,
  optOut: true,
  createdAt: true,
  updatedAt: true,
  account: { select: { id: true, name: true } },
  emails: {
    select: { id: true, email: true, isPrimary: true },
    orderBy: [{ isPrimary: 'desc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.ContactSelect

// ---------------------------------------------------------------------------
// listContacts
// ---------------------------------------------------------------------------

export async function listContacts(params: ListContactsParams) {
  const {
    page = 1,
    limit = 20,
    sort = 'createdAt',
    order = 'desc',
    search,
    accountId,
    tags,
  } = params

  const where: Prisma.ContactWhereInput = {
    deletedAt: null,
    ...(accountId && { accountId }),
    ...(tags && tags.length > 0 && { tags: { hasSome: tags } }),
    ...(search && {
      OR: [
        { firstName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { lastName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { jobTitle: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { emails: { some: { email: { contains: search, mode: Prisma.QueryMode.insensitive } } } },
        { account: { name: { contains: search, mode: Prisma.QueryMode.insensitive } } },
      ],
    }),
  }

  const allowedSorts = new Set(['createdAt', 'updatedAt', 'firstName', 'lastName'])
  const safeSortField = allowedSorts.has(sort) ? sort : 'createdAt'

  const skip = (page - 1) * limit
  const [contacts, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      select: CONTACT_SELECT,
      skip,
      take: limit,
      orderBy: { [safeSortField]: order },
    }),
    prisma.contact.count({ where }),
  ])

  return {
    contacts,
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  }
}

// ---------------------------------------------------------------------------
// createContact
// ---------------------------------------------------------------------------

export async function createContact(data: {
  firstName: string
  lastName: string
  email?: string | null
  phone?: string | null
  jobTitle?: string | null
  accountId?: string | null
  tags?: string[]
  preferredChannel?: string | null
  timezone?: string | null
  optOut?: boolean
}) {
  const { email, ...rest } = data

  return prisma.contact.create({
    data: {
      ...rest,
      tags: rest.tags ?? [],
      ...(email && {
        emails: { create: [{ email: email.trim().toLowerCase(), isPrimary: true }] },
      }),
    },
    select: CONTACT_SELECT,
  })
}

// ---------------------------------------------------------------------------
// getContactById — full profile + deals + last 20 activities + counts
// ---------------------------------------------------------------------------

export async function getContactById(id: string) {
  const contact = await prisma.contact.findFirst({
    where: { id, deletedAt: null },
    select: {
      ...CONTACT_SELECT,
      leads: {
        where: { deletedAt: null },
        select: { id: true, firstName: true, lastName: true, email: true, status: true, score: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
    },
  })
  if (!contact) throw serviceError(404, 'Contact not found')

  const [deals, activities, dealAggregate] = await Promise.all([
    prisma.deal.findMany({
      where: { contactId: id, deletedAt: null },
      select: {
        id: true,
        title: true,
        value: true,
        currency: true,
        probability: true,
        closedAt: true,
        createdAt: true,
        stage: { select: { id: true, name: true } },
        account: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    prisma.activity.findMany({
      where: { relatedId: id, relatedType: 'CONTACT' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    }),
    prisma.deal.aggregate({
      where: { contactId: id, deletedAt: null },
      _count: true,
      _sum: { value: true },
    }),
  ])

  return {
    ...contact,
    deals,
    activities,
    dealCount: dealAggregate._count,
    totalDealValue: Number(dealAggregate._sum.value ?? 0),
    activityCount: activities.length,
  }
}

// ---------------------------------------------------------------------------
// updateContact
// ---------------------------------------------------------------------------

export async function updateContact(
  id: string,
  data: Partial<{
    firstName: string
    lastName: string
    email: string | null
    phone: string | null
    jobTitle: string | null
    accountId: string | null
    tags: string[]
    preferredChannel: string | null
    timezone: string | null
    optOut: boolean
  }>,
) {
  const existing = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Contact not found')

  const { email, ...rest } = data
  const updateData: Prisma.ContactUpdateInput = { ...rest }

  // If account is being changed or cleared
  if ('accountId' in data) {
    updateData.account = data.accountId
      ? { connect: { id: data.accountId } }
      : { disconnect: true }
    delete (updateData as Record<string, unknown>).accountId
  }

  await prisma.contact.update({ where: { id }, data: updateData })

  // Handle email update separately: upsert primary email
  if (email !== undefined) {
    if (email) {
      const existing_email = await prisma.contactEmail.findFirst({
        where: { contactId: id, isPrimary: true },
      })
      if (existing_email) {
        await prisma.contactEmail.update({
          where: { id: existing_email.id },
          data: { email: email.trim().toLowerCase() },
        })
      } else {
        await prisma.contactEmail.create({
          data: { contactId: id, email: email.trim().toLowerCase(), isPrimary: true },
        })
      }
    }
  }

  return prisma.contact.findFirst({ where: { id }, select: CONTACT_SELECT })
}

// ---------------------------------------------------------------------------
// softDeleteContact
// ---------------------------------------------------------------------------

export async function softDeleteContact(id: string) {
  const existing = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Contact not found')
  await prisma.contact.update({ where: { id }, data: { deletedAt: new Date() } })
}

// ---------------------------------------------------------------------------
// Tag management
// ---------------------------------------------------------------------------

export async function addContactTags(id: string, tagsToAdd: string[]) {
  const contact = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: { id: true, tags: true } })
  if (!contact) throw serviceError(404, 'Contact not found')

  const merged = Array.from(new Set([...contact.tags, ...tagsToAdd.map((t) => t.trim()).filter(Boolean)]))
  return prisma.contact.update({ where: { id }, data: { tags: merged }, select: CONTACT_SELECT })
}

export async function removeContactTags(id: string, tagsToRemove: string[]) {
  const contact = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: { id: true, tags: true } })
  if (!contact) throw serviceError(404, 'Contact not found')

  const removeSet = new Set(tagsToRemove)
  const updated = contact.tags.filter((t) => !removeSet.has(t))
  return prisma.contact.update({ where: { id }, data: { tags: updated }, select: CONTACT_SELECT })
}

// ---------------------------------------------------------------------------
// getActivities for contact (used by ActivityTimeline endpoint)
// ---------------------------------------------------------------------------

export async function getContactActivities(id: string, limit = 50) {
  const contact = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!contact) throw serviceError(404, 'Contact not found')

  return prisma.activity.findMany({
    where: { relatedId: id, relatedType: 'CONTACT' },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { user: { select: { id: true, firstName: true, lastName: true } } },
  })
}
