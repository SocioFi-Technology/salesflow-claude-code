import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mock @salesflow/db before importing the service
// ---------------------------------------------------------------------------

vi.mock('@salesflow/db', () => {
  return {
    prisma: {
      user: { findMany: vi.fn() },
      lead: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        count: vi.fn(),
      },
      activity: { findMany: vi.fn() },
      $transaction: vi.fn(),
    },
    Prisma: {
      QueryMode: { insensitive: 'insensitive' },
    },
  }
})

import { prisma } from '@salesflow/db'
import {
  listLeads,
  createLead,
  getLeadById,
  updateLead,
  softDeleteLead,
  importLeads,
  getRoundRobinAssignee,
} from './leads.service.js'

// ---------------------------------------------------------------------------
// Typed mock helpers
// ---------------------------------------------------------------------------

const mockLead = prisma.lead as unknown as {
  findMany: ReturnType<typeof vi.fn>
  findFirst: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  count: ReturnType<typeof vi.fn>
}

const mockUser = prisma.user as unknown as {
  findMany: ReturnType<typeof vi.fn>
}

const mockActivity = prisma.activity as unknown as {
  findMany: ReturnType<typeof vi.fn>
}

const mockTx = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>
}

// Fake lead factory
function fakeLead(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lead-1',
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    phone: null,
    company: 'Acme',
    jobTitle: null,
    source: null,
    status: 'NEW',
    score: 60,
    customFields: null,
    assignedToId: 'user-1',
    accountId: null,
    contactId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ---------------------------------------------------------------------------
// listLeads
// ---------------------------------------------------------------------------

describe('listLeads', () => {
  it('REP sees only their own leads (scoped by userId)', async () => {
    const lead = fakeLead({ assignedToId: 'rep-1' })
    mockLead.findMany.mockResolvedValue([lead])
    mockLead.count.mockResolvedValue(1)

    const result = await listLeads({ userId: 'rep-1', role: 'REP' })

    const [findManyCall] = mockLead.findMany.mock.calls
    expect(findManyCall[0].where.assignedToId).toBe('rep-1')
    expect(result.leads).toHaveLength(1)
    expect(result.leads[0].temperature).toBe('WARM') // score 60
  })

  it('MANAGER sees all leads (no assignedToId scope)', async () => {
    mockLead.findMany.mockResolvedValue([fakeLead()])
    mockLead.count.mockResolvedValue(1)

    await listLeads({ userId: 'mgr-1', role: 'MANAGER' })

    const [findManyCall] = mockLead.findMany.mock.calls
    expect(findManyCall[0].where.assignedToId).toBeUndefined()
  })

  it('MANAGER can filter by assignedToId', async () => {
    mockLead.findMany.mockResolvedValue([])
    mockLead.count.mockResolvedValue(0)

    await listLeads({ userId: 'mgr-1', role: 'MANAGER', assignedToId: 'rep-99' })

    const [findManyCall] = mockLead.findMany.mock.calls
    expect(findManyCall[0].where.assignedToId).toBe('rep-99')
  })

  it('applies score range filter', async () => {
    mockLead.findMany.mockResolvedValue([])
    mockLead.count.mockResolvedValue(0)

    await listLeads({ userId: 'mgr-1', role: 'MANAGER', scoreMin: 50, scoreMax: 80 })

    const [findManyCall] = mockLead.findMany.mock.calls
    expect(findManyCall[0].where.score).toEqual({ gte: 50, lte: 80 })
  })

  it('returns correct pagination meta', async () => {
    mockLead.findMany.mockResolvedValue(Array(5).fill(fakeLead()))
    mockLead.count.mockResolvedValue(45)

    const result = await listLeads({ userId: 'mgr-1', role: 'MANAGER', page: 2, limit: 5 })

    expect(result.meta).toEqual({ total: 45, page: 2, limit: 5, pages: 9 })
  })
})

// ---------------------------------------------------------------------------
// getRoundRobinAssignee
// ---------------------------------------------------------------------------

describe('getRoundRobinAssignee', () => {
  it('returns the REP with fewest assigned leads', async () => {
    mockUser.findMany.mockResolvedValue([{ id: 'rep-3', _count: { assignedLeads: 2 } }])

    const id = await getRoundRobinAssignee()
    expect(id).toBe('rep-3')
  })

  it('returns null when no active REPs exist', async () => {
    mockUser.findMany.mockResolvedValue([])
    const id = await getRoundRobinAssignee()
    expect(id).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// createLead
// ---------------------------------------------------------------------------

describe('createLead', () => {
  it('auto-assigns via round-robin when no assignedToId provided', async () => {
    mockLead.findFirst.mockResolvedValue(null) // no duplicate
    mockUser.findMany.mockResolvedValue([{ id: 'rep-2', _count: { assignedLeads: 1 } }])
    const created = fakeLead({ assignedToId: 'rep-2' })
    mockLead.create.mockResolvedValue(created)

    const { lead } = await createLead(
      { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
      'req-user',
    )

    const [createCall] = mockLead.create.mock.calls
    expect(createCall[0].data.assignedToId).toBe('rep-2')
    expect(lead.temperature).toBe('WARM')
  })

  it('uses explicit assignedToId when provided', async () => {
    mockLead.findFirst.mockResolvedValue(null)
    const created = fakeLead({ assignedToId: 'explicit-rep' })
    mockLead.create.mockResolvedValue(created)

    await createLead(
      { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com', assignedToId: 'explicit-rep' },
      'req-user',
    )

    const [createCall] = mockLead.create.mock.calls
    expect(createCall[0].data.assignedToId).toBe('explicit-rep')
    // user.findMany should NOT be called (no round-robin needed)
    expect(mockUser.findMany).not.toHaveBeenCalled()
  })

  it('returns warning when email duplicate exists (does not block)', async () => {
    mockLead.findFirst.mockResolvedValue({ id: 'existing-lead' })
    mockUser.findMany.mockResolvedValue([{ id: 'rep-1', _count: { assignedLeads: 0 } }])
    mockLead.create.mockResolvedValue(fakeLead())

    const result = await createLead(
      { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
      'req-user',
    )

    expect(result.warning).toContain('already exists')
    expect(result.lead).toBeDefined() // lead was still created
  })

  it('falls back to requestingUserId when no REPs available', async () => {
    mockLead.findFirst.mockResolvedValue(null)
    mockUser.findMany.mockResolvedValue([]) // no REPs
    const created = fakeLead({ assignedToId: 'req-user' })
    mockLead.create.mockResolvedValue(created)

    await createLead(
      { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
      'req-user',
    )

    const [createCall] = mockLead.create.mock.calls
    expect(createCall[0].data.assignedToId).toBe('req-user')
  })
})

// ---------------------------------------------------------------------------
// getLeadById
// ---------------------------------------------------------------------------

describe('getLeadById', () => {
  it('throws 404 when lead not found', async () => {
    mockLead.findFirst.mockResolvedValue(null)

    await expect(getLeadById('missing')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Lead not found',
    })
  })

  it('returns lead with activities', async () => {
    const lead = fakeLead()
    mockLead.findFirst.mockResolvedValue(lead)
    mockActivity.findMany.mockResolvedValue([{ id: 'act-1', type: 'NOTE' }])

    const result = await getLeadById('lead-1')

    expect(result.activities).toHaveLength(1)
    expect(result.temperature).toBe('WARM')
  })
})

// ---------------------------------------------------------------------------
// updateLead
// ---------------------------------------------------------------------------

describe('updateLead', () => {
  it('throws 404 when lead not found', async () => {
    mockLead.findFirst.mockResolvedValue(null)

    await expect(
      updateLead('missing', { status: 'CONTACTED' }, { sub: 'rep-1', role: 'REP' }),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('throws 403 when REP tries to edit another REP lead', async () => {
    mockLead.findFirst.mockResolvedValue(fakeLead({ assignedToId: 'other-rep' }))

    await expect(
      updateLead('lead-1', { status: 'CONTACTED' }, { sub: 'rep-1', role: 'REP' }),
    ).rejects.toMatchObject({ statusCode: 403 })
  })

  it('allows REP to update their own lead', async () => {
    const existing = fakeLead({ assignedToId: 'rep-1' })
    mockLead.findFirst.mockResolvedValue(existing)
    const updated = { ...existing, status: 'CONTACTED' }
    mockLead.update.mockResolvedValue(updated)

    const result = await updateLead('lead-1', { status: 'CONTACTED' }, { sub: 'rep-1', role: 'REP' })

    expect(result.status).toBe('CONTACTED')
  })

  it('allows MANAGER to update any lead', async () => {
    const existing = fakeLead({ assignedToId: 'rep-99' })
    mockLead.findFirst.mockResolvedValue(existing)
    mockLead.update.mockResolvedValue(existing)

    await expect(
      updateLead('lead-1', { score: 80 }, { sub: 'mgr-1', role: 'MANAGER' }),
    ).resolves.toBeDefined()
  })
})

// ---------------------------------------------------------------------------
// softDeleteLead
// ---------------------------------------------------------------------------

describe('softDeleteLead', () => {
  it('throws 404 when lead not found', async () => {
    mockLead.findFirst.mockResolvedValue(null)

    await expect(
      softDeleteLead('missing', { sub: 'mgr-1', role: 'MANAGER' }),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('throws 403 when REP tries to delete another REP lead', async () => {
    mockLead.findFirst.mockResolvedValue(fakeLead({ assignedToId: 'other-rep' }))

    await expect(
      softDeleteLead('lead-1', { sub: 'rep-1', role: 'REP' }),
    ).rejects.toMatchObject({ statusCode: 403 })
  })

  it('soft-deletes (sets deletedAt)', async () => {
    mockLead.findFirst.mockResolvedValue(fakeLead({ assignedToId: 'rep-1' }))
    mockLead.update.mockResolvedValue({})

    await softDeleteLead('lead-1', { sub: 'rep-1', role: 'REP' })

    const [updateCall] = mockLead.update.mock.calls
    expect(updateCall[0].data.deletedAt).toBeInstanceOf(Date)
  })
})

// ---------------------------------------------------------------------------
// importLeads
// ---------------------------------------------------------------------------

const VALID_CSV = `firstname,lastname,email,company\nJohn,Smith,john@example.com,Acme\nJane,Doe,jane@example.com,Globex`

describe('importLeads', () => {
  const baseParams = {
    columnMapping: { firstname: 'firstName', lastname: 'lastName' },
    strategy: 'skip' as const,
    assignedToId: 'rep-1',
  }

  it('throws 400 for empty CSV', async () => {
    await expect(
      importLeads({ csvText: 'only,header', ...baseParams }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('strategy skip: skips duplicate rows', async () => {
    // Transaction: first row duplicate, second row new
    mockTx.$transaction
      .mockResolvedValueOnce('skipped')
      .mockResolvedValueOnce('imported')

    const result = await importLeads({ csvText: VALID_CSV, ...baseParams, strategy: 'skip' })

    expect(result.imported).toBe(1)
    expect(result.skipped).toBe(1)
    expect(result.errors).toHaveLength(0)
  })

  it('strategy overwrite: updates existing rows', async () => {
    mockTx.$transaction
      .mockResolvedValueOnce('imported')
      .mockResolvedValueOnce('imported')

    const result = await importLeads({ csvText: VALID_CSV, ...baseParams, strategy: 'overwrite' })

    expect(result.imported).toBe(2)
    expect(result.skipped).toBe(0)
  })

  it('strategy create_new: always creates', async () => {
    mockTx.$transaction
      .mockResolvedValueOnce('imported')
      .mockResolvedValueOnce('imported')

    const result = await importLeads({ csvText: VALID_CSV, ...baseParams, strategy: 'create_new' })

    expect(result.imported).toBe(2)
  })

  it('records row error on transaction failure', async () => {
    mockTx.$transaction
      .mockResolvedValueOnce('imported')
      .mockRejectedValueOnce(new Error('DB constraint'))

    const result = await importLeads({ csvText: VALID_CSV, ...baseParams })

    expect(result.imported).toBe(1)
    expect(result.skipped).toBe(1)
    expect(result.errors[0]).toMatchObject({ row: 3, reason: 'DB constraint' })
  })

  it('validates rows and records schema errors', async () => {
    const badCsv = `firstname,lastname,email\nJohn,,not-an-email`

    const result = await importLeads({ csvText: badCsv, ...baseParams })

    expect(result.skipped).toBe(1)
    expect(result.errors[0].row).toBe(2)
    expect(result.errors[0].reason).toBeTruthy()
  })
})
