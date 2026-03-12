import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { prisma } from '@salesflow/db'
import { getRoundRobinAssignee } from '../leads/leads.service.js'
import { slidingWindowLimit } from '../../lib/redis.js'
import { DEFAULT_FIELDS } from '../forms/forms.service.js'
import type { FormField } from '../forms/forms.service.js'

// ── Constants ────────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// 10 requests per IP per hour
const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60 * 60 * 1000

// ── Validation ───────────────────────────────────────────────────────────────

const PublicLeadBodySchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  email: z.string().email('Invalid email address'),
  company: z.string().max(200).optional(),
  phone: z.string().max(30).optional(),
  source: z.string().max(50).optional(),
  formId: z.string().max(50).optional(),
  // Honeypot — bots fill this; humans leave it empty
  _hp: z.string().optional(),
})

// ── HTML helpers ─────────────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

function buildFormHtml(opts: {
  formId: string
  title: string
  fields: FormField[]
  apiBase: string
}): string {
  const { formId, title, fields, apiBase } = opts

  const fieldInputs = fields
    .map((f) => {
      const required = f.required ? 'required' : ''
      const requiredMark = f.required ? '<span aria-hidden="true" style="color:#ef4444">*</span>' : ''
      return `
      <div class="field">
        <label for="sf-${escapeHtml(f.name)}">${escapeHtml(f.label)} ${requiredMark}</label>
        <input
          id="sf-${escapeHtml(f.name)}"
          name="${escapeHtml(f.name)}"
          type="${escapeHtml(f.type)}"
          autocomplete="${f.name === 'email' ? 'email' : f.name === 'phone' ? 'tel' : 'on'}"
          ${required}
          placeholder="${escapeHtml(f.label)}"
        />
        <span class="field-error" id="err-${escapeHtml(f.name)}"></span>
      </div>`
    })
    .join('\n')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f8fafc;
      min-height: 100vh;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 32px 16px;
      color: #1e293b;
    }
    .card {
      background: #ffffff;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(0,0,0,.08), 0 4px 16px rgba(0,0,0,.06);
      padding: 32px;
      width: 100%;
      max-width: 440px;
    }
    h1 {
      font-size: 1.25rem;
      font-weight: 600;
      margin-bottom: 24px;
      color: #0f172a;
    }
    .field { margin-bottom: 16px; }
    label {
      display: block;
      font-size: 0.75rem;
      font-weight: 500;
      color: #475569;
      margin-bottom: 5px;
    }
    input {
      display: block;
      width: 100%;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 12px;
      font-size: 0.875rem;
      color: #1e293b;
      outline: none;
      transition: border-color .15s, box-shadow .15s;
    }
    input:focus {
      border-color: #3b82f6;
      box-shadow: 0 0 0 3px rgba(59,130,246,.15);
    }
    input.invalid { border-color: #ef4444; }
    .field-error {
      display: block;
      min-height: 1rem;
      font-size: 0.7rem;
      color: #ef4444;
      margin-top: 3px;
    }
    /* Honeypot — hidden from real users */
    .hp-field { display: none !important; }
    .submit-btn {
      display: block;
      width: 100%;
      margin-top: 8px;
      padding: 10px 16px;
      background: #2563eb;
      color: #fff;
      font-size: 0.875rem;
      font-weight: 600;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      transition: background .15s, opacity .15s;
    }
    .submit-btn:hover { background: #1d4ed8; }
    .submit-btn:disabled { opacity: .55; cursor: not-allowed; }
    .msg {
      display: none;
      margin-top: 16px;
      padding: 12px 14px;
      border-radius: 6px;
      font-size: 0.875rem;
    }
    .msg.success { background: #f0fdf4; color: #15803d; border: 1px solid #bbf7d0; }
    .msg.error   { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .footer-note {
      margin-top: 14px;
      text-align: center;
      font-size: 0.7rem;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <form id="sf-form" novalidate>
      ${fieldInputs}

      <!-- Honeypot: hidden field — bots fill it, humans don't -->
      <div class="hp-field" aria-hidden="true">
        <input type="text" name="_hp" id="sf-hp" tabindex="-1" autocomplete="off" />
      </div>

      <div id="sf-msg" class="msg" role="alert"></div>

      <button type="submit" class="submit-btn" id="sf-submit">Submit</button>
      <p class="footer-note">We'll be in touch soon.</p>
    </form>
  </div>

  <script>
    (function () {
      var form    = document.getElementById('sf-form');
      var btn     = document.getElementById('sf-submit');
      var msgBox  = document.getElementById('sf-msg');
      var API     = '${escapeHtml(apiBase)}/public/leads';
      var FORM_ID = '${escapeHtml(formId)}';

      function showMsg(text, type) {
        msgBox.textContent = text;
        msgBox.className = 'msg ' + type;
        msgBox.style.display = 'block';
        postResize();
      }

      function postResize() {
        var h = document.body.scrollHeight;
        window.parent.postMessage({ type: 'sf-resize', formId: FORM_ID, height: h }, '*');
      }

      // Initial resize signal after DOM paints
      window.addEventListener('load', postResize);

      form.addEventListener('submit', function (e) {
        e.preventDefault();

        // Clear previous errors
        msgBox.style.display = 'none';
        document.querySelectorAll('.field-error').forEach(function(el) { el.textContent = ''; });
        document.querySelectorAll('input').forEach(function(el) { el.classList.remove('invalid'); });

        // Client-side required check
        var inputs = form.querySelectorAll('input[required]');
        var hasError = false;
        inputs.forEach(function (inp) {
          if (!inp.value.trim()) {
            var errEl = document.getElementById('err-' + inp.name);
            if (errEl) errEl.textContent = (inp.labels[0] ? inp.labels[0].textContent.replace('*','').trim() : inp.name) + ' is required';
            inp.classList.add('invalid');
            hasError = true;
          }
        });
        if (hasError) { postResize(); return; }

        // Gather values
        var data = { formId: FORM_ID };
        new FormData(form).forEach(function (val, key) { data[key] = val; });

        btn.disabled = true;
        btn.textContent = 'Submitting\u2026';

        fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
          .then(function (res) { return res.json().then(function (j) { return { ok: res.ok, json: j }; }); })
          .then(function (r) {
            if (r.ok && r.json.data && r.json.data.success) {
              form.style.display = 'none';
              showMsg(r.json.data.message || "Thanks! We\u2019ll be in touch.", 'success');
            } else {
              showMsg(r.json.error || 'Submission failed. Please try again.', 'error');
              btn.disabled = false;
              btn.textContent = 'Submit';
            }
          })
          .catch(function () {
            showMsg('Network error. Please check your connection and try again.', 'error');
            btn.disabled = false;
            btn.textContent = 'Submit';
          });
      });
    })();
  </script>
</body>
</html>`
}

// ── Plugin ────────────────────────────────────────────────────────────────────

/**
 * Public routes — no auth required.
 * Registered under /public
 *
 *   GET  /public/forms/:formId   → standalone HTML lead-capture page
 *   POST /public/leads           → create lead (honeypot + Redis rate limit)
 *   GET  /embed.js               → embed script (registered separately in app.ts)
 */
export const publicRoutes: FastifyPluginAsync = async (app) => {
  // Force CORS * for all routes in this plugin
  app.addHook('onSend', async (_req, reply) => {
    for (const [k, v] of Object.entries(CORS_HEADERS)) reply.header(k, v)
  })

  app.options('*', async (_req, reply) => {
    reply.headers(CORS_HEADERS).code(204).send()
  })

  // ── GET /public/forms/:formId ─────────────────────────────────────────────
  // Returns a standalone HTML page — no JSON, no React.
  app.get('/forms/:formId', async (request, reply) => {
    const { formId } = request.params as { formId: string }

    let title = 'Contact Us'
    let fields: FormField[] = DEFAULT_FIELDS

    // Try to load form from DB; fall back to defaults for 'default' or missing forms
    if (formId !== 'default') {
      const form = await prisma.form.findFirst({
        where: { id: formId, deletedAt: null, isActive: true },
        select: { title: true, fields: true },
      })
      if (form) {
        title = form.title
        fields = form.fields as unknown as FormField[]
      }
      // If not found, still serve default layout rather than 404-ing
    }

    // Derive the API base from the request so it works in any environment
    const proto = request.headers['x-forwarded-proto'] ?? (request.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http'
    const host = request.headers.host ?? 'localhost:3000'
    const apiBase = `${proto}://${host}`

    const html = buildFormHtml({ formId, title, fields, apiBase })
    return reply.type('text/html; charset=utf-8').send(html)
  })

  // ── POST /public/leads ────────────────────────────────────────────────────
  app.post('/leads', async (request, reply) => {
    // ── 1. Honeypot check (before rate limit — free check)
    const rawBody = request.body as Record<string, unknown>
    if (rawBody['_hp'] && String(rawBody['_hp']).trim() !== '') {
      // Silently succeed — bot trapped
      return reply.code(200).send({ data: { success: true, message: "Thanks! We'll be in touch." }, error: null })
    }

    // ── 2. Redis sliding-window rate limit: 10 req / IP / hour
    const ip =
      (request.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
      request.ip ??
      'unknown'

    try {
      const { allowed, retryAfterMs } = await slidingWindowLimit(
        `rate:public:leads:${ip}`,
        RATE_LIMIT,
        RATE_WINDOW_MS,
      )
      if (!allowed) {
        const retryAfterSec = Math.ceil(retryAfterMs / 1000)
        return reply
          .code(429)
          .header('Retry-After', String(retryAfterSec))
          .send({ data: null, error: 'Too many requests. Please try again later.' })
      }
    } catch (redisErr) {
      // Redis unavailable — log and allow through (degrade gracefully)
      app.log.warn({ err: redisErr }, 'Redis unavailable; skipping rate limit')
    }

    // ── 3. Validate body
    const parsed = PublicLeadBodySchema.safeParse(rawBody)
    if (!parsed.success) {
      const msg = parsed.error.errors[0]?.message ?? 'Invalid request'
      return reply.code(400).send({ data: null, error: msg })
    }

    const { email, firstName, lastName, company, phone, formId } = parsed.data

    // ── 4. Resolve assignee: use form's assignToId if formId given, else round-robin
    let assignedToId: string | null = null
    if (formId && formId !== 'default') {
      const form = await prisma.form.findFirst({
        where: { id: formId, deletedAt: null, isActive: true },
        select: { assignToId: true },
      })
      assignedToId = form?.assignToId ?? null
    }
    if (!assignedToId) {
      assignedToId = await getRoundRobinAssignee()
    }

    // ── 5. Create lead
    await prisma.lead.create({
      data: {
        firstName: firstName?.trim() || 'Unknown',
        lastName: lastName?.trim() || 'Unknown',
        email: email.trim(),
        phone: phone?.trim() || null,
        company: company?.trim() || null,
        source: 'WEBSITE',
        assignedToId,
      },
      select: { id: true },
    })

    return reply.code(201).send({
      data: { success: true, message: "Thanks! We'll be in touch." },
      error: null,
    })
  })
}
