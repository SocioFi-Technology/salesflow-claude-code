import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../lib/api'

interface ImportWizardProps {
  onClose: () => void
  onImported: () => void
}

type DuplicateStrategy = 'skip' | 'overwrite' | 'create_new'

const PRISMA_FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'company',
  'jobTitle',
  'source',
] as const

type PrismaField = (typeof PRISMA_FIELDS)[number]

const FIELD_LABELS: Record<PrismaField, string> = {
  firstName: 'First Name',
  lastName: 'Last Name',
  email: 'Email',
  phone: 'Phone',
  company: 'Company',
  jobTitle: 'Job Title',
  source: 'Source',
}

function guessField(header: string): PrismaField | '' {
  const h = header.toLowerCase().replace(/[\s_-]/g, '')
  if (h.includes('firstname') || h === 'first') return 'firstName'
  if (h.includes('lastname') || h === 'last') return 'lastName'
  if (h.includes('email')) return 'email'
  if (h.includes('phone') || h.includes('mobile') || h.includes('tel')) return 'phone'
  if (h.includes('company') || h.includes('org') || h.includes('account')) return 'company'
  if (h.includes('title') || h.includes('position') || h.includes('job')) return 'jobTitle'
  if (h.includes('source') || h.includes('channel')) return 'source'
  return ''
}

function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length === 0) return { headers: [], rows: [] }

  function parseLine(line: string): string[] {
    const result: string[] = []
    let cur = ''
    let inQuote = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuote = !inQuote
        }
      } else if (ch === ',' && !inQuote) {
        result.push(cur)
        cur = ''
      } else {
        cur += ch
      }
    }
    result.push(cur)
    return result
  }

  const headers = parseLine(lines[0])
  const rows = lines.slice(1).map(parseLine)
  return { headers, rows }
}

export default function ImportWizard({ onClose, onImported }: ImportWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [file, setFile] = useState<File | null>(null)
  const [csvHeaders, setCsvHeaders] = useState<string[]>([])
  const [csvPreviewRows, setCsvPreviewRows] = useState<string[][]>([])

  const [columnMapping, setColumnMapping] = useState<Record<string, PrismaField | ''>>({})
  const [strategy, setStrategy] = useState<DuplicateStrategy>('skip')

  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<{ imported: number; skipped: number; errors: number; errorDetails: string[] } | null>(null)
  const [stepError, setStepError] = useState<string | null>(null)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function handleFile(f: File) {
    setFile(f)
    setStepError(null)
    const reader = new FileReader()
    reader.onload = (e) => {
      const text = e.target?.result as string
      const { headers, rows } = parseCSV(text)
      setCsvHeaders(headers)
      setCsvPreviewRows(rows.slice(0, 3))
      const autoMap: Record<string, PrismaField | ''> = {}
      for (const h of headers) {
        autoMap[h] = guessField(h)
      }
      setColumnMapping(autoMap)
      setStep(2)
    }
    reader.readAsText(f)
  }

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(false)
      const f = e.dataTransfer.files[0]
      if (f && f.name.endsWith('.csv')) {
        handleFile(f)
      } else {
        setStepError('Please upload a .csv file')
      }
    },
    [],
  )

  async function handleImport() {
    setImporting(true)
    setStepError(null)
    try {
      const mappingForServer: Record<string, string> = {}
      for (const [csvCol, prismaField] of Object.entries(columnMapping)) {
        if (prismaField) mappingForServer[csvCol] = prismaField
      }

      const formData = new FormData()
      formData.append('file', file!)
      formData.append('columnMapping', JSON.stringify(mappingForServer))
      formData.append('strategy', strategy)

      const res = await api.post<{
        data: { imported: number; skipped: number; errors: number; errorDetails: string[] } | null
        error: string | null
      }>('/leads/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })

      if (res.data.error) {
        setStepError(res.data.error)
        return
      }

      setResult(res.data.data!)
      setStep(3)
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Import failed'
      setStepError(msg)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <div className="flex items-center gap-4">
            <h2 className="text-lg font-semibold text-gray-900">Import Leads</h2>
            <div className="flex items-center gap-1.5">
              {([1, 2, 3] as const).map((s) => (
                <div key={s} className="flex items-center gap-1.5">
                  <div
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                      step === s
                        ? 'bg-blue-600 text-white'
                        : step > s
                        ? 'bg-green-500 text-white'
                        : 'bg-gray-200 text-gray-500'
                    }`}
                  >
                    {step > s ? '✓' : s}
                  </div>
                  <span className="text-xs text-gray-500">{['Upload', 'Map Columns', 'Done'][s - 1]}</span>
                  {s < 3 && <div className="h-px w-4 bg-gray-200" />}
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-6 py-5">
          {stepError && (
            <div className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{stepError}</div>
          )}

          {/* Step 1: Upload */}
          {step === 1 && (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-8 py-16 transition-colors ${
                dragging ? 'border-blue-400 bg-blue-50' : 'border-gray-300 bg-gray-50 hover:border-gray-400 hover:bg-gray-100'
              }`}
            >
              <svg className="mb-3 h-10 w-10 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
              </svg>
              <p className="text-sm font-medium text-gray-700">Drag & drop your CSV file here</p>
              <p className="mt-1 text-xs text-gray-500">or click to browse</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleFile(f)
                }}
              />
            </div>
          )}

          {/* Step 2: Column Mapping */}
          {step === 2 && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">
                Map your CSV columns to lead fields. Unmapped columns are ignored.
              </p>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">CSV Column</th>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Maps To</th>
                      {csvPreviewRows[0] && (
                        <>
                          <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Row 1</th>
                          {csvPreviewRows[1] && <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Row 2</th>}
                          {csvPreviewRows[2] && <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Row 3</th>}
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {csvHeaders.map((header, idx) => (
                      <tr key={header} className="hover:bg-gray-50">
                        <td className="px-3 py-2 font-mono text-xs text-gray-700">{header}</td>
                        <td className="px-3 py-2">
                          <select
                            value={columnMapping[header] ?? ''}
                            onChange={(e) =>
                              setColumnMapping((prev) => ({ ...prev, [header]: e.target.value as PrismaField | '' }))
                            }
                            className="rounded border border-gray-300 px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            <option value="">(ignore)</option>
                            {PRISMA_FIELDS.map((f) => (
                              <option key={f} value={f}>{FIELD_LABELS[f]}</option>
                            ))}
                          </select>
                        </td>
                        {csvPreviewRows.map((row, ri) => (
                          <td key={ri} className="px-3 py-2 text-xs text-gray-500 max-w-[120px] truncate">
                            {row[idx] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
                <p className="mb-2 text-xs font-semibold text-gray-700 uppercase tracking-wide">Duplicate Strategy</p>
                <div className="flex flex-col gap-2">
                  {([
                    { value: 'skip', label: 'Skip', desc: 'Keep existing lead, skip the CSV row' },
                    { value: 'overwrite', label: 'Overwrite', desc: 'Update existing lead with CSV data' },
                    { value: 'create_new', label: 'Create New', desc: 'Always create a new lead (allows duplicates)' },
                  ] as const).map(({ value, label, desc }) => (
                    <label key={value} className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name="strategy"
                        value={value}
                        checked={strategy === value}
                        onChange={() => setStrategy(value)}
                        className="mt-0.5"
                      />
                      <span className="text-sm">
                        <span className="font-medium text-gray-800">{label}</span>
                        <span className="ml-1 text-gray-500">— {desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Results */}
          {step === 3 && result && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-4">
                <div className="rounded-lg bg-green-50 p-4 text-center">
                  <p className="text-2xl font-bold text-green-700">{result.imported}</p>
                  <p className="text-sm text-green-600">Imported</p>
                </div>
                <div className="rounded-lg bg-amber-50 p-4 text-center">
                  <p className="text-2xl font-bold text-amber-700">{result.skipped}</p>
                  <p className="text-sm text-amber-600">Skipped</p>
                </div>
                <div className="rounded-lg bg-red-50 p-4 text-center">
                  <p className="text-2xl font-bold text-red-700">{result.errors}</p>
                  <p className="text-sm text-red-600">Errors</p>
                </div>
              </div>

              {result.errorDetails.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
                  <p className="mb-2 text-xs font-semibold text-red-700 uppercase tracking-wide">Error Details</p>
                  <ul className="space-y-1">
                    {result.errorDetails.slice(0, 10).map((detail, i) => (
                      <li key={i} className="text-xs text-red-600">{detail}</li>
                    ))}
                    {result.errorDetails.length > 10 && (
                      <li className="text-xs text-red-500 italic">…and {result.errorDetails.length - 10} more</li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
          {step === 1 && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
          )}
          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-md px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {importing ? 'Importing…' : 'Import'}
              </button>
            </>
          )}
          {step === 3 && (
            <button
              type="button"
              onClick={() => { onImported(); onClose() }}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
