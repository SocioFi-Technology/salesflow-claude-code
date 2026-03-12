import { Routes, Route, Navigate } from 'react-router-dom'
import { ProtectedRoute } from '../components/ProtectedRoute'
import { AppShell } from '../components/AppShell'
import LoginPage from '../pages/LoginPage'
import DashboardPage from '../pages/DashboardPage'
import LeadsPage from '../pages/LeadsPage'
import LeadDetailPage from '../pages/LeadDetailPage'
import PipelinePage from '../pages/PipelinePage'
import DealDetailPage from '../pages/DealDetailPage'
import ContactsPage from '../pages/ContactsPage'
import ContactDetailPage from '../pages/ContactDetailPage'
import AccountsPage from '../pages/AccountsPage'
import AccountDetailPage from '../pages/AccountDetailPage'
import TasksPage from '../pages/TasksPage'
import FormsPage from '../pages/FormsPage'
import EmbedFormPage from '../pages/EmbedFormPage'
import SettingsPage from '../pages/SettingsPage'

export function AppRouter() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/login" element={<LoginPage />} />

      {/* Public embed — no auth, no AppShell */}
      <Route path="/embed/:formId" element={<EmbedFormPage />} />

      {/* Protected — wrapped in AppShell (sidebar + layout) */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/leads" element={<LeadsPage />} />
          <Route path="/leads/:id" element={<LeadDetailPage />} />
          <Route path="/pipeline" element={<PipelinePage />} />
          <Route path="/deals/:id" element={<DealDetailPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/contacts/:id" element={<ContactDetailPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/accounts/:id" element={<AccountDetailPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/forms" element={<FormsPage />} />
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
  )
}
