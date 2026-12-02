// Admin switch for Beta pricing. The browser sends { enabled: true | false }.
// Turning Beta off moves unlocked Beta-priced subscriptions to the standard
// price at the next renewal. proration_behavior is none, so there is no
// mid-cycle charge. Locked Beta-for-life members are left on the Beta price.
// Do not deploy until William says so. No Stripe key belongs in this file.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { withSupabase } from 'npm:@supabase/server@1'
import { bridgeServiceRole } from '../_shared/stripe-env.ts'
import { readStripeEnv, stripeClient } from '../_shared/stripe-client.ts'
import { BillingError, publicMessage } from '../_shared/billing-guard.mjs'
import { enabledFromBody, metaUser, setBetaMode } from '../_shared/billing-beta-mode.mjs'
import { applyCors, preflightResponse } from '../_shared/billing-cors.mjs'

bridgeServiceRole()

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

function messageOf(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message || '')
  return ''
}

function userClient(req: Request) {
  const url = Deno.env.get('SUPABASE_URL') || ''
  const key = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: req.headers.get('authorization') || '' } }
  })
}

const authed = withSupabase({ auth: 'user', cors: 'disabled' }, async (req, ctx) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' })
  const env = readStripeEnv()
  let body: unknown = {}
  try {
    body = await req.json()
  } catch (_err) {
    body = {}
  }
  const admin = ctx.supabaseAdmin
  const user = userClient(req)
  try {
    const stripe = stripeClient(env.key, env.testMode)
    const result = await setBetaMode({
      stripe: stripe,
      secretKey: env.key,
      testMode: env.testMode,
      enabled: enabledFromBody(body),
      db: {
        isAdmin: async function () {
          // account_is_admin reads private.is_admin() for this caller's JWT.
          const { data, error } = await user.rpc('account_is_admin')
          if (error) throw new BillingError('Beta pricing could not be changed.', 500)
          return data === true
        },
        applyMode: async function (enabled: boolean) {
          // set_beta_enabled calls private.is_admin() again before it writes.
          const { error } = await user.rpc('set_beta_enabled', { p_enabled: enabled })
          if (!error) return
          if (/only the admin/i.test(messageOf(error))) {
            throw new BillingError('Only the admin can change Beta pricing.', 403)
          }
          throw new BillingError('Beta pricing could not be changed.', 500)
        },
        profileForSubscription: async function (subscription: { id?: string; metadata?: Record<string, string> }) {
          const subId = subscription && subscription.id
          if (subId) {
            const bySub = await admin
              .from('profiles')
              .select('id, beta_locked')
              .eq('stripe_subscription_id', subId)
              .maybeSingle()
            if (bySub.error) throw new BillingError('Beta pricing could not be changed.', 500)
            if (bySub.data) return bySub.data
          }
          const userId = metaUser(subscription && subscription.metadata)
          if (!userId) return null
          const byUser = await admin
            .from('profiles')
            .select('id, beta_locked')
            .eq('id', userId)
            .maybeSingle()
          if (byUser.error) throw new BillingError('Beta pricing could not be changed.', 500)
          return byUser.data
        }
      }
    })
    return json(result.status, result.body)
  } catch (err) {
    const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status: number }).status) : 500
    return json(status || 500, { error: publicMessage(err, 'Beta pricing could not be changed.') })
  }
})

export default {
  fetch: async (req: Request, ctx?: unknown) => {
    if (req.method === 'OPTIONS') return preflightResponse(req.headers.get('origin'))
    const response = await authed(req, ctx)
    return applyCors(req, response)
  }
}
