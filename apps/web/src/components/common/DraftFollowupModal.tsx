import { useState, useRef } from 'react'
import { api } from '../../lib/api'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Tone = 'professional' | 'friendly' | 'concise'
type RelatedType = 'LEAD' | 'DEAL' | 'CONTACT'

interface Props {
  relatedId:   string
  relatedType: RelatedType
  onClose:     () => void
}

interface DraftResult {
  draftId: string
  subject: string
  body:    string
}

// ---------------------------------------------------------------------------
// Tone options
// ---------------------------------------------------------------------------

const TONES: { value: Tone; icon: string; label: string; desc: string }[] = [
  {
    value: 'professional',
    icon:  '💼',
    label: 'Professional',
    desc:  'Formal & polished',
  },
  {
    value: 'friendly',
    icon:  '🤝',
    label: 'Friendly',
    desc:  'Warm & approachable',
  },
  {
    value: 'concise',
    icon:  '⚡',
    label: 'Concise',
    desc:  'Short & direct',
  },
]

// ---------------------------------------------------------------------------
// Skeleton loader
// ---------------------------------------------------------------------------

function DraftSkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      <div className="h-4 bg-gray-200 rounded w-1/3" />
      <div className="h-8 bg-gray-200 rounded" />
      <div className="h-4 bg-gray-200 rounded w-1/4 mt-4" />
      <div className="space-y-2">
        <div className="h-4 bg-gray-200 rounded" />
        <div className="h-4 bg-gray-200 rounded w-5/6" />
        <div className="h-4 bg-gray-200 rounded w-4/6" />
        <div className="h-4 bg-gray-200 rounded w-5/6" />
        <div className="h-4 bg-gray-200 rounded w-3/6" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function DraftFollowupModal({ relatedId, relatedType, onClose }: Props) {
  // Step 1 = tone selector, Step 2 = draft display
  const [step,         setStep]         = useState<1 | 2>(1)
  const [tone,         setTone]         = useState<Tone>('professional')
  const [loading,      setLoading]      = useState(false)
  const [error,        setError]        = useState<string | null>(null)
  const [draft,        setDraft]        = useState<DraftResult | null>(null)
  const [subject,      setSubject]      = useState('')
  const [body,         setBody]         = useState('')
  const [rating,       setRating]       = useState<1 | -1 | null>(null)
  const [copied,       setCopied]       = useState(false)
  const [markedUsed,   setMarkedUsed]   = useState(false)
  const ratingDone     = useRef(false)

  // ── Generate draft ─────────────────────────────────────────────────────────

  async function generate(overrideTone?: Tone) {
    const activeTone = overrideTone ?? tone
    setLoading(true)
    setError(null)

    // Map relatedType to the correct body key
    const body_key =
      relatedType === 'LEAD'    ? 'leadId'
      : relatedType === 'DEAL'  ? 'dealId'
      : 'contactId'

    try {
      const res = await api.post<{ data: DraftResult | null; error: string | null }>(
        '/ai/draft-followup',
        { [body_key]: relatedId, tone: activeTone },
      )
      if (res.data.error || !res.data.data) {
        setError(res.data.error ?? 'Generation failed')
        return
      }
      const d = res.data.data
      setDraft(d)
      setSubject(d.subject)
      setBody(d.body)
      setRating(null)
      ratingDone.current = false
      setMarkedUsed(false)
      setStep(2)
    } catch {
      setError('Failed to generate draft. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // ── Rate draft ─────────────────────────────────────────────────────────────

  async function handleRating(value: 1 | -1) {
    if (!draft || ratingDone.current) return
    ratingDone.current = true
    setRating(value)
    // Convert thumbs up (1) / down (-1) to 1–5 scale (5 or 1)
    const numericRating = value === 1 ? 5 : 1
    try {
      await api.patch(`/ai/drafts/${draft.draftId}/rating`, { rating: numericRating })
    } catch { /* ignore */ }
  }

  // ── Copy to clipboard ─────────────────────────────────────────────────────

  async function handleCopy() {
    const text = `Subject: ${subject}\n\n${body}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }

  // ── Mark as used ──────────────────────────────────────────────────────────

  async function handleMarkUsed() {
    if (!draft || markedUsed) return
    setMarkedUsed(true)
    try {
      await api.patch(`/ai/drafts/${draft.draftId}/used`, {})
    } catch { /* ignore */ }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <span className="text-lg">✨</span>
            <h2 className="font-semibold text-gray-900">
              {step === 1 ? 'Draft Follow-up Email' : 'Your Draft'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">

          {/* ── Step 1: Tone selector ── */}
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">
                Choose a tone for your follow-up email. The AI will craft a personalised draft
                based on recent activity — no sensitive data is sent to the AI.
              </p>

              <div className="grid grid-cols-3 gap-3">
                {TONES.map((t) => (
                  <button
                    key={t.value}
                    onClick={() => setTone(t.value)}
                    className={[
                      'flex flex-col items-center gap-1 rounded-xl border-2 py-4 px-2 transition-all',
                      tone === t.value
                        ? 'border-indigo-500 bg-indigo-50'
                        : 'border-gray-200 hover:border-gray-300',
                    ].join(' ')}
                  >
                    <span className="text-2xl">{t.icon}</span>
                    <span className="font-medium text-sm text-gray-900">{t.label}</span>
                    <span className="text-xs text-gray-500 text-center">{t.desc}</span>
                  </button>
                ))}
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                  {error}
                  <button
                    className="ml-2 underline font-medium"
                    onClick={() => generate()}
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── Step 2: Draft display ── */}
          {step === 2 && (
            <div className="space-y-4">
              {loading ? (
                <DraftSkeleton />
              ) : (
                <>
                  {/* Subject */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                      Subject
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {/* Body */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                      Body
                    </label>
                    <textarea
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      rows={8}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />
                  </div>

                  {/* Rating */}
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-xs text-gray-500">Was this helpful?</span>
                    <button
                      onClick={() => handleRating(1)}
                      disabled={ratingDone.current}
                      className={[
                        'text-lg transition-opacity',
                        rating === 1  ? 'opacity-100' : 'opacity-40 hover:opacity-80',
                        ratingDone.current ? 'cursor-default' : 'cursor-pointer',
                      ].join(' ')}
                      title="Thumbs up"
                    >
                      👍
                    </button>
                    <button
                      onClick={() => handleRating(-1)}
                      disabled={ratingDone.current}
                      className={[
                        'text-lg transition-opacity',
                        rating === -1 ? 'opacity-100' : 'opacity-40 hover:opacity-80',
                        ratingDone.current ? 'cursor-default' : 'cursor-pointer',
                      ].join(' ')}
                      title="Thumbs down"
                    >
                      👎
                    </button>
                  </div>

                  {error && (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                      {error}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-3">
          {step === 1 ? (
            <>
              <button
                onClick={onClose}
                className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => generate()}
                disabled={loading}
                className="flex items-center gap-2 px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Generating…
                  </>
                ) : (
                  <>✨ Generate</>
                )}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setStep(1)
                    setError(null)
                  }}
                  className="px-3 py-2 text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg transition-colors"
                >
                  ← Back
                </button>
                <button
                  onClick={() => generate(tone)}
                  disabled={loading}
                  className="px-3 py-2 text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg disabled:opacity-50 transition-colors"
                >
                  {loading ? 'Regenerating…' : '↺ Regenerate'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  {copied ? '✓ Copied!' : '📋 Copy'}
                </button>
                <button
                  onClick={handleMarkUsed}
                  disabled={markedUsed}
                  className={[
                    'px-4 py-2 text-sm font-medium rounded-lg transition-colors',
                    markedUsed
                      ? 'bg-green-100 text-green-700 cursor-default'
                      : 'bg-indigo-600 text-white hover:bg-indigo-700',
                  ].join(' ')}
                >
                  {markedUsed ? '✓ Marked as Used' : 'Mark as Used'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
