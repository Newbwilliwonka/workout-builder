// Google OAuth start, callback, disconnect, and status.
// Google redirects the browser with GET and no Supabase JWT, so verify_jwt is off.
// Every non-callback action checks the signed-in user with supabase.auth.getUser(jwt).
// Do not deploy until William says so.
import { withSupabase } from 'npm:@supabase/server@1'
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { bridgeServiceRole } from '../_shared/stripe-env.ts'
import { applyCors, preflightResponse } from '../_shared/billing-cors.mjs'
import { handleOauth, supabaseDb } from '../_shared/gcal-handlers.mjs'

bridgeServiceRole()

function envOf(): Record<string, string> {
  return {
    GOOGLE_CLIENT_ID: Deno.env.get('GOOGLE_CLIENT_ID') || '',
    GOOGLE_CLIENT_SECRET: Deno.env.get('GOOGLE_CLIENT_SECRET') || '',
    GCAL_TOKEN_KEY: Deno.env.get('GCAL_TOKEN_KEY') || ''
  }
}

function bearer(req: Request): string {
  const header = req.headers.get('authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match ? match[1].trim() : ''
}

async function userIdFromJwt(jwt: string): Promise<string> {
  if (!jwt) return ''
  const url = Deno.env.get('SUPABASE_URL') || ''
  const key = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  if (!url || !key) return ''
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  const { data, error } = await supabase.auth.getUser(jwt)
  if (error || !data || !data.user || !data.user.id) return ''
  return data.user.id
}

const open = withSupabase({ auth: 'none' }, async (req, ctx) => {
  const userId = req.method === 'GET' ? '' : await userIdFromJwt(bearer(req))
  return handleOauth(req, {
    db: supabaseDb(ctx.supabaseAdmin),
    env: envOf(),
    fetchImpl: fetch,
    userId: userId
  })
})

export default {
  fetch: async (req: Request, ctx?: unknown) => {
    if (req.method === 'OPTIONS') return preflightResponse(req.headers.get('origin'))
    const response = await open(req, ctx)
    if (response.status >= 300 && response.status < 400) return response
    return applyCors(req, response)
  }
}
