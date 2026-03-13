import { prisma, Prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListAccountsParams {
  page?: number
  limit?: number
  sort?: string
  order?: 'asc' | 'desc'
  search?: string
  industry?: string
  size?: string
}

// ---------------------------------------------------------------------------
// listAccounts
// ---------------------------------------------------------------------------

export async function listAccounts(params: ListAccountsParams) {
  const {
    page = 1,
    limit = 20,
    sort = 'createdAt',
    order = 'desc',
    search,
    industry,
    size,
  } = params

  const where: Prisma.AccountWhereInput = {
    deletedAt: null,
    ...(industry && { industry: { contains: industry, mode: Prisma.QueryMode.insensitive } }),
    ...(size && { size: size as Prisma.EnumAccountSizeFilter['equals'] }),
    ...(search && {
      OR: [
        { name: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { domain: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { industry: { contains: search, mode: Prisma.QueryMode.insensitive } },
      ],
    }),
  }

  const allowedSorts = new Set(['createdAt', 'updatedAt', 'name'])
  const safeSortField = allowedSorts.has(sort) ? sort : 'createdAt'
  const skip = (page - 1) * limit

  const [accounts, total] = await Promise.all([
    prisma.account.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [safeSortField]: order },
      select: {
        id: true,
        name: true,
        domain: true,
        industry: true,
        website: true,
        size: true,
        location: true,
        createdAt: true,
        _count: {
          select: {
            contacts: { where: { deletedAt: null } },
            deals: { where: { deletedAt: null } },
          },
        },
      },
    }),
    prisma.account.count({ where }),
  ])

  // Compute totalDealValue for each account in one batch query
  const accountIds = accounts.map((a) => a.id)
  const dealAggregates = await prisma.deal.groupBy({
    by: ['accountId'],
    where: { accountId: { in: accountIds }, deletedAt: null },
    _sum: { value: true },
  })
  const dealValueMap = new Map(dealAggregates.map((d) => [d.accountId, Number(d._sum.value ?? 0)]))

  return {
    accounts: accounts.map((a) => ({
      ...a,
      contactCount: a._count.contacts,
      dealCount: a._count.deals,
      totalDealValue: dealValueMap.get(a.id) ?? 0,
    })),
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  }
}

// ---------------------------------------------------------------------------
// createAccount
// ---------------------------------------------------------------------------

export async function createAccount(data: {
  name: string
  domain?: string | null
  industry?: string | null
  website?: string | null
  phone?: string | null
  address?: string | null
  size?: string | null
  location?: string | null
}) {
  const { size, ...rest } = data
  return prisma.account.create({
    data: {
      ...rest,
      ...(size && { size: size as Prisma.AccountCreateInput['size'] }),
    },
  })
}

// ---------------------------------------------------------------------------
// getAccountById — full account + contacts + deals + activity rollup
// ---------------------------------------------------------------------------

export async function getAccountById(id: string) {
  const account = await prisma.account.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      name: true,
      domain: true,
      industry: true,
      website: true,
      phone: true,
      address: true,
      size: true,
      location: true,
      createdAt: true,
      updatedAt: true,
    },
  })
  if (!account) throw serviceError(404, 'Account not found')

  const [contacts, deals, activities, dealAggregate, activityCount] = await Promise.all([
    prisma.contact.findMany({
      where: { accountId: id, deletedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        jobTitle: true,
        phone: true,
        tags: true,
        emails: {
          select: { email: true, isPrimary: true },
          orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
          take: 1,
        },
      },
      orderBy: { firstName: 'asc' },
    }),
    prisma.deal.findMany({
      where: { accountId: id, deletedAt: null },
      select: {
        id: true,
        title: true,
        value: true,
        currency: true,
        probability: true,
        closedAt: true,
        createdAt: true,
        contact: { select: { id: true, firstName: true, lastName: true } },
        stage: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.activity.findMany({
      where: { relatedId: id, relatedType: 'ACCOUNT' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    }),
    prisma.deal.aggregate({
      where: { accountId: id, deletedAt: null },
      _count: true,
      _sum: { value: true },
    }),
    prisma.activity.count({ where: { relatedId: id, relatedType: 'ACCOUNT' } }),
  ])

  return {
    ...account,
    contacts,
    deals,
    activities,
    contactCount: contacts.length,
    dealCount: dealAggregate._count,
    totalDealValue: Number(dealAggregate._sum.value ?? 0),
    activityCount,
  }
}

// ---------------------------------------------------------------------------
// updateAccount
// ---------------------------------------------------------------------------

export async function updateAccount(
  id: string,
  data: Partial<{
    name: string
    domain: string | null
    industry: string | null
    website: string | null
    phone: string | null
    address: string | null
    size: string | null
    location: string | null
  }>,
) {
  const existing = await prisma.account.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Account not found')

  const { size, ...rest } = data
  const updateData: Prisma.AccountUpdateInput = {
    ...rest,
    ...(size !== undefined && { size: size ? (size as Prisma.AccountUpdateInput['size']) : null }),
  }

  return prisma.account.update({ where: { id }, data: updateData })
}

// ---------------------------------------------------------------------------
// softDeleteAccount
// ---------------------------------------------------------------------------

export async function softDeleteAccount(id: string) {
  const existing = await prisma.account.findFirst({ where: { id, deletedAt: null }, select: { id: true } })
  if (!existing) throw serviceError(404, 'Account not found')
  await prisma.account.update({ where: { id }, data: { deletedAt: new Date() } })
}
