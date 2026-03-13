import { PrismaClient, Role, LeadStatus, LeadSource, AccountSize } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('Seeding database...')

  const adminPassword = await bcrypt.hash('Admin123!', 12)
  const repPassword = await bcrypt.hash('Rep12345!', 12)

  // Admin user — idempotent: always sync password so credentials stay predictable
  const admin = await prisma.user.upsert({
    where: { email: 'admin@salesflow.dev' },
    update: { password: adminPassword },
    create: {
      email: 'admin@salesflow.dev',
      password: adminPassword,
      firstName: 'Admin',
      lastName: 'User',
      role: Role.ADMIN,
    },
  })

  // Rep user
  const rep = await prisma.user.upsert({
    where: { email: 'rep@salesflow.dev' },
    update: { password: repPassword },
    create: {
      email: 'rep@salesflow.dev',
      password: repPassword,
      firstName: 'Sales',
      lastName: 'Rep',
      role: Role.REP,
    },
  })

  // Sample account
  const account = await prisma.account.upsert({
    where: { domain: 'acme.com' },
    update: {},
    create: {
      name: 'Acme Corp',
      domain: 'acme.com',
      industry: 'Technology',
      website: 'https://acme.com',
      size: AccountSize.MEDIUM,
    },
  })

  // Sample contact with email
  let contact = await prisma.contact.findFirst({
    where: { emails: { some: { email: 'alice@acme.com' } } },
  })
  if (!contact) {
    contact = await prisma.contact.create({
      data: {
        firstName: 'Alice',
        lastName: 'Johnson',
        jobTitle: 'VP Engineering',
        accountId: account.id,
        emails: {
          create: { email: 'alice@acme.com', isPrimary: true },
        },
      },
    })
  }

  // Sales Pipeline — idempotent: skip if canonical pipeline already exists
  let pipeline = await prisma.pipeline.findFirst({ where: { name: 'Sales Pipeline' } })
  if (!pipeline) {
    // Remove any stale default flag before creating the canonical pipeline
    await prisma.pipeline.updateMany({ where: { isDefault: true }, data: { isDefault: false } })
    pipeline = await prisma.pipeline.create({
      data: {
        name: 'Sales Pipeline',
        isDefault: true,
        stages: {
          create: [
            { name: 'Lead In',       probability: 10,  order: 1, color: '#94a3b8' },
            { name: 'Contacted',     probability: 20,  order: 2, color: '#60a5fa' },
            { name: 'Qualified',     probability: 40,  order: 3, color: '#818cf8' },
            { name: 'Proposal Sent', probability: 60,  order: 4, color: '#f59e0b' },
            { name: 'Negotiation',   probability: 75,  order: 5, color: '#f97316' },
            { name: 'Closed Won',    probability: 100, order: 6, color: '#22c55e' },
            { name: 'Closed Lost',   probability: 0,   order: 7, color: '#ef4444' },
          ],
        },
      },
    })
  }

  // Sample leads
  const leadData = [
    {
      firstName: 'Alice',
      lastName: 'Johnson',
      email: 'alice@acme.com',
      company: 'Acme Corp',
      jobTitle: 'VP Engineering',
      source: LeadSource.WEBSITE,
      status: LeadStatus.QUALIFIED,
      score: 82,
    },
    {
      firstName: 'Bob',
      lastName: 'Smith',
      email: 'bob@example.com',
      company: 'Example Inc',
      source: LeadSource.COLD_OUTREACH,
      status: LeadStatus.NEW,
      score: 35,
    },
    {
      firstName: 'Carol',
      lastName: 'White',
      email: 'carol@demo.io',
      company: 'Demo IO',
      source: LeadSource.REFERRAL,
      status: LeadStatus.CONTACTED,
      score: 61,
    },
  ]

  for (const ld of leadData) {
    const existing = await prisma.lead.findFirst({ where: { email: ld.email } })
    if (!existing) {
      await prisma.lead.create({
        data: {
          ...ld,
          accountId: ld.company === 'Acme Corp' ? account.id : undefined,
          contactId: ld.email === 'alice@acme.com' ? contact.id : undefined,
          assignedToId: rep.id,
        },
      })
    }
  }

  console.log(`Seeded: admin=${admin.email}, rep=${rep.email}, account=${account.name}, pipeline=${pipeline.name}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
