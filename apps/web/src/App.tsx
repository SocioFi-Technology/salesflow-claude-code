import { Routes, Route, Navigate } from 'react-router-dom'
import { ProtectedRoute } from './components/ProtectedRoute'
import LoginPage from './pages/LoginPage'

export default function App() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/login" element={<LoginPage />} />

      {/* Protected — redirects to /login if no token */}
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<Navigate to="/leads" replace />} />
        <Route path="/leads" element={<div>Leads — coming S3/S4</div>} />
        <Route path="/pipeline" element={<div>Pipeline — coming S7/S8</div>} />
        <Route path="/dashboard" element={<div>Dashboard — coming S12/S13</div>} />
      </Route>

      <Route path="*" element={<div>404</div>} />
    </Routes>
  )
}
