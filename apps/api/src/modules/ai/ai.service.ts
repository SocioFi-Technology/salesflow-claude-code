import Anthropic from '@anthropic-ai/sdk'
import { prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Anthropic client (singleton)
// ---------------------------------------------------------------------------

let _anthropic: Anthropic | null = null

function getAnthropic(): Anthropic {
  if (!_anthropic) {
    _anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  }
  return _anthropic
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
// PII Anonymization
// ---------------------------------------------------------------------------

function anonymizeName(firstName?: string | null, lastName?: string | null): string {
  if (!firstName && !lastName) return '[CONTACT_NAME]'
  return '[CONTACT_NAME]'
}

function anonymizeText(text: string): string {
  // Redact email addresses
  text = text.replace(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, '[EMAIL]')
  // Redact phone numbers (various formats)
  text = text.replace(/(\+?[\d\s\-().]{7,})/g, (match) => {
    const digits = match.replace(/\D/g, '')
    return digits.length >= 7 ? '[PHONE]' : match
  })
  return text
}

// ---------------------------------------------------------------------------
// Context builders
// ---------------------------------------------------------------------------

async function buildLeadContext(leadId: string) {
  const lead = await prisma.lead.findFirst({
    where:  { id: leadId, deletedAt: null },
    select: {
      firstName:  true,
      lastName:   true,
      email:      true,
      phone:      true,
      company:    true,
      jobTitle:   true,
      source:     true,
      status:     true,
      score:      true,
      activities: {
        where:   { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take:    5,
        select:  { type: true, notes: true, createdAt: true },
      },
    },
  })
  if (!lead) throw serviceError(404, 'Lead not found')

  return {
    relatedType: 'LEAD' as const,
    contactDisplay: anonymizeName(lead.firstName, lead.lastName),
    company:        lead.company ? '[COMPANY]' : null,
    jobTitle:       lead.jobTitle ?? null,
    source:         lead.source  ?? null,
    status:         lead.status  ?? null,
    score:          lead.score,
    activities:     lead.activities.map((a) => ({
      type:    a.type,
      notes:   a.notes ? anonymizeText(a.notes) : null,
      date:    a.createdAt.toISOString().split('T')[0],
    })),
    dealStage:   null as string | null,
    dealValue:   null as number | null,
  }
}

async function buildDealContext(dealId: string) {
  const deal = await prisma.deal.findFirst({
    where:  { id: dealId, deletedAt: null },
    select: {
      title:    true,
      value:    true,
      currency: true,
      stage:    { select: { name: true, probability: true } },
      contact:  { select: { firstName: true, lastName: true, email: true, phone: true } },
      account:  { select: { name: true } },
      activities: {
        where:   { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take:    5,
        select:  { type: true, notes: true, createdAt: true },
      },
    },
  })
  if (!deal) throw serviceError(404, 'Deal not found')

  return {
    relatedType:    'DEAL' as const,
    contactDisplay: anonymizeName(deal.contact.firstName, deal.contact.lastName),
    company:        deal.account ? '[COMPANY]' : null,
    jobTitle:       null as string | null,
    source:         null as string | null,
    status:         null as string | null,
    score:          null as number | null,
    activities:     deal.activities.map((a) => ({
      type:  a.type,
      notes: a.notes ? anonymizeText(a.notes) : null,
      date:  a.createdAt.toISOString().split('T')[0],
    })),
    dealStage:  deal.stage?.name ?? null,
    dealValue:  deal.value ?? null,
  }
}

async function buildContactContext(contactId: string) {
  const contact = await prisma.contact.findFirst({
    where:  { id: contactId, deletedAt: null },
    select: {
      firstName: true,
      lastName:  true,
      email:     true,
      phone:     true,
      jobTitle:  true,
      account:   { select: { name: true } },
      activities: {
        where:   { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take:    5,
        select:  { type: true, notes: true, createdAt: true },
      },
    },
  })
  if (!contact) throw serviceError(404, 'Contact not found')

  return {
    relatedType:    'CONTACT' as const,
    contactDisplay: anonymizeName(contact.firstName, contact.lastName),
    company:        contact.account ? '[COMPANY]' : null,
    jobTitle:       contact.jobTitle ?? null,
    source:         null as string | null,
    status:         null as string | null,
    score:          null as number | null,
    activities:     contact.activities.map((a) => ({
      type:  a.type,
      notes: a.notes ? anonymizeText(a.notes) : null,
      date:  a.createdAt.toISOString().split('T')[0],
    })),
    dealStage:  null as string | null,
    dealValue:  null as number | null,
  }
}

// ---------------------------------------------------------------------------
// Anthropic prompt builder + caller
// ---------------------------------------------------------------------------

type Tone = 'professional' | 'friendly' | 'concise'

const TONE_DESC: Record<Tone, string> = {
  professional: 'formal and professional',
  friendly:     'warm and approachable',
  concise:      'brief and direct (under 80 words)',
}

function buildPrompt(ctx: Awaited<ReturnType<typeof buildLeadContext>>, tone: Tone): string {
  const lines: string[] = [
    `Contact: ${ctx.contactDisplay}`,
    ctx.company  ? `Company: ${ctx.company}`  : '',
    ctx.jobTitle ? `Job title: ${ctx.jobTitle}` : '',
    ctx.source   ? `Lead source: ${ctx.source}` : '',
    ctx.status   ? `Lead status: ${ctx.status}` : '',
    ctx.score    !== null ? `Lead score: ${ctx.score}/100` : '',
    ctx.dealStage  ? `Current deal stage: ${ctx.dealStage}` : '',
    ctx.dealValue  ? `Deal value: ${ctx.dealValue}` : '',
  ].filter(Boolean)

  if (ctx.activities.length > 0) {
    lines.push('', 'Recent activities (newest first):')
    for (const a of ctx.activities) {
      lines.push(`  - [${a.date}] ${a.type}${a.notes ? ': ' + a.notes.slice(0, 120) : ''}`)
    }
  }

  return lines.join('\n')
}

async function callAnthropic(prompt: string, tone: Tone): Promise<{ subject: string; body: string }> {
  const anthropic = getAnthropic()

  const systemPrompt = [
    'You are a professional sales assistant writing follow-up emails on behalf of a sales rep.',
    `Tone: ${TONE_DESC[tone]}.`,
    'Rules:',
    '- Keep the email under 150 words.',
    '- Do NOT include any placeholder text like [Name] or [Your Name].',
    '- Do NOT auto-fill the contact\'s actual name — they have been anonymized.',
    '- Sign off as "The Sales Team".',
    '- Output ONLY valid JSON in the shape: { "subject": "...", "body": "..." }',
    '- No markdown, no code fences, just the JSON object.',
  ].join('\n')

  const userMessage = `Write a follow-up email for this prospect:\n\n${prompt}`

  // With timeout race
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(serviceError(503, 'AI service timed out')), 10_000),
  )

  const callPromise = anthropic.messages.create({
    model:      'claude-sonnet-4-6',
    max_tokens: 600,
    system:     systemPrompt,
    messages:   [{ role: 'user', content: userMessage }],
  })

  const response = await Promise.race([callPromise, timeoutPromise])

  const rawText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim()

  return parseJsonDraft(rawText)
}

function parseJsonDraft(raw: string): { subject: string; body: string } {
  // Strip possible markdown code fences
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const parsed = JSON.parse(cleaned) as unknown
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'subject' in parsed &&
    'body' in parsed &&
    typeof (parsed as { subject: unknown }).subject === 'string' &&
    typeof (parsed as { body: unknown }).body === 'string'
  ) {
    return {
      subject: (parsed as { subject: string }).subject,
      body:    (parsed as { body: string }).body,
    }
  }
  throw new Error('Invalid JSON shape from AI')
}

// ---------------------------------------------------------------------------
// draftFollowup — main exported function
// ---------------------------------------------------------------------------

export async function draftFollowup(params: {
  leadId?:    string
  dealId?:    string
  contactId?: string
  tone:       Tone
  userId:     string
}): Promise<{ draftId: string; subject: string; body: string }> {
  const { leadId, dealId, contactId, tone, userId } = params

  // Build anonymised context
  let ctx: Awaited<ReturnType<typeof buildLeadContext>>
  if (leadId) {
    ctx = await buildLeadContext(leadId)
  } else if (dealId) {
    ctx = await buildDealContext(dealId)
  } else if (contactId) {
    ctx = await buildContactContext(contactId)
  } else {
    throw serviceError(400, 'One of leadId, dealId, or contactId is required')
  }

  const prompt = buildPrompt(ctx, tone)

  // Call Anthropic — retry once on JSON parse failure
  let draft: { subject: string; body: string }
  try {
    draft = await callAnthropic(prompt, tone)
  } catch (err) {
    // Retry once if it's a parse error (not a timeout/network error)
    if (err instanceof SyntaxError || (err as Error).message === 'Invalid JSON shape from AI') {
      draft = await callAnthropic(prompt, tone)
    } else {
      throw err
    }
  }

  // Persist
  const relatedId = (leadId ?? dealId ?? contactId) as string

  const saved = await prisma.aIDraft.create({
    data: {
      relatedId,
      relatedType:   ctx.relatedType,
      userId,
      tone,
      promptContext: { activities: ctx.activities.length, tone, relatedType: ctx.relatedType },
      subject:       draft.subject,
      body:          draft.body,
    },
    select: { id: true },
  })

  return { draftId: saved.id, subject: draft.subject, body: draft.body }
}

// ---------------------------------------------------------------------------
// rateDraft — PATCH /ai/drafts/:id/rating
// ---------------------------------------------------------------------------

export async function rateDraft(draftId: string, rating: number, userId: string): Promise<void> {
  const existing = await prisma.aIDraft.findFirst({
    where:  { id: draftId, userId },
    select: { id: true },
  })
  if (!existing) throw serviceError(404, 'Draft not found')

  await prisma.aIDraft.update({
    where: { id: draftId },
    data:  { rating },
  })
}

// ---------------------------------------------------------------------------
// markDraftUsed — PATCH /ai/drafts/:id/used
// ---------------------------------------------------------------------------

export async function markDraftUsed(draftId: string, userId: string): Promise<void> {
  const existing = await prisma.aIDraft.findFirst({
    where:  { id: draftId, userId },
    select: { id: true },
  })
  if (!existing) throw serviceError(404, 'Draft not found')

  await prisma.aIDraft.update({
    where: { id: draftId },
    data:  { usedAt: new Date() },
  })
}
