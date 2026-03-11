import { PrismaClient, Role, LeadStatus } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('Seeding database...')

  // Admin user
  const admin = await prisma.user.upsert({
    where: { email: 'admin@salesflow.dev' },
    update: {},
    create: {
      email: 'admin@salesflow.dev',
      passwordHash: await bcrypt.hash('Admin1234!', 12),
      name: 'Admin User',
      role: Role.ADMIN,
    },
  })

  // Rep user
  const rep = await prisma.user.upsert({
    where: { email: 'rep@salesflow.dev' },
    update: {},
    create: {
      email: 'rep@salesflow.dev',
      passwordHash: await bcrypt.hash('Rep12345!', 12),
      name: 'Sales Rep',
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
    },
  })

  // Sample leads
  const leadData = [
    {
      firstName: 'Alice',
      lastName: 'Johnson',
      email: 'alice@acme.com',
      company: 'Acme Corp',
      jobTitle: 'VP Engineering',
      source: 'Website',
      status: LeadStatus.QUALIFIED,
      score: 82,
    },
    {
      firstName: 'Bob',
      lastName: 'Smith',
      email: 'bob@example.com',
      company: 'Example Inc',
      source: 'Cold Outreach',
      status: LeadStatus.NEW,
      score: 35,
    },
    {
      firstName: 'Carol',
      lastName: 'White',
      email: 'carol@demo.io',
      company: 'Demo IO',
      source: 'Referral',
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
          assignedToId: rep.id,
        },
      })
    }
  }

  console.log(`Seeded: admin=${admin.email}, rep=${rep.email}, account=${account.name}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
