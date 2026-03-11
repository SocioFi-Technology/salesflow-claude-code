export type Role = 'ADMIN' | 'MANAGER' | 'REP' | 'VIEWER'

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
  isActive: boolean
  lastLoginAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface AuthTokenPayload {
  sub: string   // user id
  email: string
  role: Role
  iat: number
  exp: number
}
