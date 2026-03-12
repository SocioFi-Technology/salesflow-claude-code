import axios from 'axios'

// Module-level token ref — updated by AuthContext, read by interceptor (no hooks needed)
let _token: string | null = null

export function setAuthToken(token: string | null) {
  _token = token
}

export const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  if (_token) config.headers.Authorization = `Bearer ${_token}`
  return config
})

api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error.response?.status === 401) {
      _token = null
      localStorage.removeItem('sf_token')
      // Only redirect if not already on the login page
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  },
)
