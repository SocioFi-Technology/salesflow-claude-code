import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { NotificationBell } from './common/NotificationBell'

interface NavItem {
  label: string
  to: string
  adminOnly?: boolean
  superAdminOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Leads', to: '/leads' },
  { label: 'Pipeline', to: '/pipeline' },
  { label: 'Contacts', to: '/contacts' },
  { label: 'Accounts', to: '/accounts' },
  { label: 'Tasks', to: '/tasks' },
  { label: 'Forms', to: '/forms', adminOnly: true },
  { label: '⚙ Settings', to: '/settings', superAdminOnly: true },
]

export function Sidebar() {
  const { user, logout } = useAuth()

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly) return user?.role === 'ADMIN'
    if (item.adminOnly) return user?.role === 'ADMIN' || user?.role === 'MANAGER'
    return true
  })

  return (
    <aside className="flex flex-col w-56 min-h-screen bg-gray-900 text-gray-100">
      {/* Logo + bell */}
      <div className="px-5 py-4 border-b border-gray-700 flex items-center justify-between">
        <span className="text-lg font-semibold tracking-tight">SalesFlow</span>
        <NotificationBell />
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {visibleItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              [
                'flex items-center px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white',
              ].join(' ')
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/* User / logout */}
      <div className="px-4 py-4 border-t border-gray-700">
        <p className="text-xs text-gray-400 truncate mb-2">
          {user?.firstName} {user?.lastName}
          <span className="ml-1 text-gray-500">({user?.role})</span>
        </p>
        <button
          onClick={logout}
          className="w-full text-left text-xs text-gray-400 hover:text-white transition-colors"
        >
          Sign out
        </button>
      </div>
    </aside>
  )
}
