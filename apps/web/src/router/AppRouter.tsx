import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { ProtectedRoute } from '../components/ProtectedRoute'
import { AppShell } from '../components/AppShell'

// ── Eager (tiny, always needed) ───────────────────────────────────────────────
import LoginPage from '../pages/LoginPage'
import EmbedFormPage from '../pages/EmbedFormPage'

// ── Lazy (code-split per route) ───────────────────────────────────────────────
const DashboardPage     = lazy(() => import('../pages/DashboardPage'))
const LeadsPage         = lazy(() => import('../pages/LeadsPage'))
const LeadDetailPage    = lazy(() => import('../pages/LeadDetailPage'))
const PipelinePage      = lazy(() => import('../pages/PipelinePage'))
const DealDetailPage    = lazy(() => import('../pages/DealDetailPage'))
const ContactsPage      = lazy(() => import('../pages/ContactsPage'))
const ContactDetailPage = lazy(() => import('../pages/ContactDetailPage'))
const AccountsPage      = lazy(() => import('../pages/AccountsPage'))
const AccountDetailPage = lazy(() => import('../pages/AccountDetailPage'))
const TasksPage         = lazy(() => import('../pages/TasksPage'))
const FormsPage         = lazy(() => import('../pages/FormsPage'))
const SettingsPage      = lazy(() => import('../pages/SettingsPage'))

// ── Shared route-level fallback ────────────────────────────────────────────────
function PageFallback() {
  return (
    <div className="flex items-center justify-center h-48">
      <div className="h-7 w-7 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
    </div>
  )
}

export function AppRouter() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        {/* Public */}
        <Route path="/login" element={<LoginPage />} />

        {/* Public embed — no auth, no AppShell */}
        <Route path="/embed/:formId" element={<EmbedFormPage />} />

        {/* Protected — wrapped in AppShell (sidebar + layout) */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/dashboard"      element={<DashboardPage />} />
            <Route path="/leads"          element={<LeadsPage />} />
            <Route path="/leads/:id"      element={<LeadDetailPage />} />
            <Route path="/pipeline"       element={<PipelinePage />} />
            <Route path="/deals/:id"      element={<DealDetailPage />} />
            <Route path="/contacts"       element={<ContactsPage />} />
            <Route path="/contacts/:id"   element={<ContactDetailPage />} />
            <Route path="/accounts"       element={<AccountsPage />} />
            <Route path="/accounts/:id"   element={<AccountDetailPage />} />
            <Route path="/tasks"          element={<TasksPage />} />
            <Route path="/forms"          element={<FormsPage />} />
          </Route>
        </Route>

        {/* Admin-only */}
        <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
          <Route element={<AppShell />}>
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        {/* Catch-all → dashboard */}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  )
}
