export type Role = 'ADMIN' | 'MANAGER' | 'REP' | 'VIEWER'

export interface User {
  id: string
  email: string
  name: string
  role: Role
  createdAt: string
  updatedAt: string
}

export interface AuthTokenPayload {
  sub: string   // user id
  email: string
  role: Role
  iat: number
  exp: number
}
