import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, type APIRequestContext } from '@playwright/test'

export const base = 'http://localhost:8065'

export function adminCredentials(): { email: string; password: string } {
  const values = Object.fromEntries(
    readFileSync(new URL('../../../directus/.env', import.meta.url), 'utf8')
      .trim().split('\n').map((line) => {
        const separator = line.indexOf('=')
        return [line.slice(0, separator), line.slice(separator + 1)]
      }),
  )
  return { email: values.ADMIN_EMAIL!, password: values.ADMIN_PASSWORD! }
}

export const headers = (token: string): Record<string, string> => token ? { Authorization: `Bearer ${token}` } : {}

export async function login(request: APIRequestContext, email: string, password: string): Promise<string> {
  const response = await request.post(`${base}/auth/login`, { data: { email, password } })
  expect(response.status()).toBe(200)
  return (await response.json()).data.access_token as string
}

/** Creates a user with a random address and password. Role null means no role. */
export async function createUser(request: APIRequestContext, admin: string, role: string | null): Promise<{ id: string; token: string }> {
  const email = `album-${randomBytes(12).toString('hex')}@example.org`
  const password = randomBytes(24).toString('hex')
  const response = await request.post(`${base}/users`, { headers: headers(admin), data: { email, password, role } })
  expect(response.status()).toBe(200)
  const id = (await response.json()).data.id as string
  return { id, token: await login(request, email, password) }
}

export async function staffRole(request: APIRequestContext, admin: string): Promise<string> {
  const roles = await request.get(`${base}/roles?filter[name][_eq]=Club%20staff`, { headers: headers(admin) })
  expect(roles.status()).toBe(200)
  const rows = (await roles.json()).data as { id: string }[]
  expect(rows).toHaveLength(1)
  return rows[0]!.id
}
