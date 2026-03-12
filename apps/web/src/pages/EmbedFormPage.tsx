/**
 * EmbedFormPage — public, standalone (no AppShell, no auth required)
 * Served at /embed/:formId — designed to run inside an <iframe> on
 * any external site.
 *
 * After render (and after submit), posts an sf-resize message to the
 * parent window so the iframe can auto-resize:
 *   window.parent.postMessage({ type: 'sf-resize', formId, height }, '*')
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'

interface FormField {
  name: string
  label: string
  type: 'text' | 'email' | 'tel'
  required: boolean
}

interface FormConfig {
  id: string
  title: string
  fields: FormField[]
}

type PageState = 'loading' | 'error' | 'form' | 'success'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

export default function EmbedFormPage() {
  const { formId } = useParams<{ formId: string }>()
  const [searchParams] = useSearchParams()
  const darkMode = searchParams.get('theme') === 'dark'

  const [pageState, setPageState] = useState<PageState>('loading')
  const [config, setConfig] = useState<FormConfig | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [values, setValues] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)

  const postResize = useCallback(() => {
    if (!formId) return
    const height = containerRef.current?.scrollHeight ?? document.body.scrollHeight
    window.parent.postMessage({ type: 'sf-resize', formId, height }, '*')
  }, [formId])

  useEffect(() => {
    postResize()
  }, [pageState, postResize])

  useEffect(() => {
    if (!formId) return
    fetch(`${API_BASE}/api/public/forms/${formId}`)
      .then((r) => r.json())
      .then((res: { data: FormConfig | null; error: string | null }) => {
        if (res.error || !res.data) {
          setLoadError(res.error ?? 'Form not found')
          setPageState('error')
        } else {
          setConfig(res.data)
          const init: Record<string, string> = {}
          for (const f of res.data.fields) init[f.name] = ''
          setValues(init)
          setPageState('form')
        }
      })
      .catch(() => {
        setLoadError('Unable to load form')
        setPageState('error')
      })
  }, [formId])

  function validate(): boolean {
    if (!config) return false
    const errs: Record<string, string> = {}
    for (const field of config.fields) {
      if (field.required && !values[field.name]?.trim()) {
        errs[field.name] = `${field.label} is required`
      }
      if (field.type === 'email' && values[field.name]) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[field.name])) {
          errs[field.name] = 'Invalid email address'
        }
      }
    }
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate() || !formId) return

    setSubmitting(true)
    setSubmitError(null)

    try {
      const res = await fetch(`${API_BASE}/api/public/forms/${formId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      const json: { data: { success: boolean; redirectUrl?: string | null } | null; error: string | null } =
        await res.json()

      if (!res.ok || json.error) {
        setSubmitError(json.error ?? 'Submission failed. Please try again.')
      } else {
        if (json.data?.redirectUrl) {
          setRedirectUrl(json.data.redirectUrl)
          window.top ? (window.top.location.href = json.data.redirectUrl) : (window.location.href = json.data.redirectUrl)
        } else {
          setPageState('success')
        }
      }
    } catch {
      setSubmitError('Network error. Please check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  // ── Styles ─────────────────────────────────────────────────────────────

  const bg = darkMode ? 'bg-gray-900' : 'bg-white'
  const text = darkMode ? 'text-gray-100' : 'text-gray-900'
  const subtext = darkMode ? 'text-gray-400' : 'text-gray-500'
  const inputCls = darkMode
    ? 'block w-full rounded-md border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500'
    : 'block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
  const errorInputCls = darkMode
    ? 'block w-full rounded-md border border-red-500 bg-gray-800 px-3 py-2 text-sm text-gray-100 focus:outline-none focus:ring-2 focus:ring-red-500'
    : 'block w-full rounded-md border border-red-400 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500'
  const labelCls = `block text-xs font-medium mb-1 ${darkMode ? 'text-gray-300' : 'text-gray-700'}`

  return (
    <div ref={containerRef} className={`min-h-screen ${bg} ${text} font-sans`}>
      <div className="mx-auto max-w-lg px-6 py-8">
        {/* Loading */}
        {pageState === 'loading' && (
          <div className="flex justify-center py-12">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-200 border-t-blue-500" />
          </div>
        )}

        {/* Error loading form */}
        {pageState === 'error' && (
          <div className={`rounded-lg border ${darkMode ? 'border-red-700 bg-red-900/20' : 'border-red-200 bg-red-50'} px-4 py-6 text-center`}>
            <p className="text-sm font-medium text-red-500">{loadError ?? 'Form unavailable'}</p>
          </div>
        )}

        {/* Form */}
        {pageState === 'form' && config && (
          <>
            <h1 className={`mb-6 text-xl font-semibold ${text}`}>{config.title}</h1>
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Honeypot — hidden from real users, bots fill it */}
              <div className="sr-only" aria-hidden="true">
                <input
                  type="text"
                  name="_hp"
                  tabIndex={-1}
                  autoComplete="off"
                  value={values['_hp'] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, _hp: e.target.value }))}
                />
              </div>

              {config.fields.map((field) => (
                <div key={field.name}>
                  <label htmlFor={`sf-${field.name}`} className={labelCls}>
                    {field.label}
                    {field.required && <span className="ml-0.5 text-red-500">*</span>}
                  </label>
                  <input
                    id={`sf-${field.name}`}
                    type={field.type}
                    autoComplete={field.name === 'email' ? 'email' : field.name === 'phone' ? 'tel' : 'on'}
                    value={values[field.name] ?? ''}
                    onChange={(e) => {
                      setValues((v) => ({ ...v, [field.name]: e.target.value }))
                      if (fieldErrors[field.name]) setFieldErrors((fe) => ({ ...fe, [field.name]: '' }))
                    }}
                    className={fieldErrors[field.name] ? errorInputCls : inputCls}
                  />
                  {fieldErrors[field.name] && (
                    <p className="mt-1 text-xs text-red-500">{fieldErrors[field.name]}</p>
                  )}
                </div>
              ))}

              {submitError && (
                <div className={`rounded-md px-3 py-2 text-sm ${darkMode ? 'bg-red-900/30 text-red-400' : 'bg-red-50 text-red-700'}`}>
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? 'Submitting…' : 'Submit'}
              </button>

              <p className={`text-center text-xs ${subtext}`}>
                We'll be in touch soon.
              </p>
            </form>
          </>
        )}

        {/* Success */}
        {pageState === 'success' && (
          <div className="flex flex-col items-center py-12 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <svg className="h-7 w-7 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className={`text-lg font-semibold ${text}`}>Thanks! We'll be in touch.</h2>
            <p className={`mt-2 text-sm ${subtext}`}>Your message has been received.</p>
          </div>
        )}
      </div>
    </div>
  )
}
