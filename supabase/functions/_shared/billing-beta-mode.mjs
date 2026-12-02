import { BillingError, assertStripeKeyAllowed } from './billing-guard.mjs'
import { PLANS, lookupKey } from './billing-plans.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const LIVE = { active: true, trialing: true }
const PAGE = 100

function metaUser(meta) {
  if (!meta) return null
  const id = meta.supabase_user_id || meta.user_id || null
  return id && UUID.test(String(id)) ? String(id) : null
}

function rowsOf(listed) {
  return (listed && listed.data) || []
}

function priceIdOf(price) {
  if (!price) return ''
  if (typeof price === 'string') return price
  return price.id || ''
}

async function priceFor(stripe, plan, tier) {
  const key = lookupKey(plan, tier)
  const listed = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 })
  const price = listed && listed.data && listed.data[0]
  if (!price || price.lookup_key !== key || !price.id) {
    throw new BillingError('Beta pricing could not be changed.', 502)
  }
  return price.id
}

async function listAll(stripe, priceId, status) {
  const rows = []
  let startingAfter = ''
  for (;;) {
    const params = { price: priceId, status: status, limit: PAGE }
    if (startingAfter) params.starting_after = startingAfter
    const listed = await stripe.subscriptions.list(params)
    const data = rowsOf(listed)
    for (let i = 0; i < data.length; i++) rows.push(data[i])
    if (!listed || listed.has_more !== true || !data.length) break
    const last = data[data.length - 1]
    if (!last || !last.id || last.id === startingAfter) break
    startingAfter = last.id
  }
  return rows
}

function betaItem(subscription, betaPriceId) {
  const items = subscription && subscription.items && subscription.items.data
  if (!Array.isArray(items)) return null
  for (let i = 0; i < items.length; i++) {
    if (items[i] && items[i].id && priceIdOf(items[i].price) === betaPriceId) return items[i]
  }
  return null
}

async function profileOf(db, subscription) {
  if (!db || typeof db.profileForSubscription !== 'function') return null
  return db.profileForSubscription(subscription)
}

async function moveOne(stripe, db, subscription, betaPriceId, standardPriceId) {
  if (!subscription || !subscription.id || !LIVE[subscription.status]) return false
  const item = betaItem(subscription, betaPriceId)
  if (!item) return false
  const profile = await profileOf(db, subscription)
  if (!profile || profile.beta_locked === true) return false
  const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1
  await stripe.subscriptions.update(subscription.id, {
    items: [{ id: item.id, price: standardPriceId, quantity: quantity }],
    proration_behavior: 'none'
  }, {
    idempotencyKey: 'beta-off-' + subscription.id + '-' + standardPriceId
  })
  return true
}

export async function moveUnlockedOffBeta(stripe, db) {
  const beta = {}
  const standard = {}
  for (let i = 0; i < PLANS.length; i++) {
    beta[PLANS[i]] = await priceFor(stripe, PLANS[i], 'beta')
    standard[PLANS[i]] = await priceFor(stripe, PLANS[i], 'standard')
  }
  let moved = 0
  for (let p = 0; p < PLANS.length; p++) {
    const plan = PLANS[p]
    const statuses = ['active', 'trialing']
    for (let s = 0; s < statuses.length; s++) {
      const rows = await listAll(stripe, beta[plan], statuses[s])
      for (let i = 0; i < rows.length; i++) {
        const did = await moveOne(stripe, db, rows[i], beta[plan], standard[plan])
        if (did) moved += 1
      }
    }
  }
  return moved
}

export function enabledFromBody(body) {
  if (!body || typeof body !== 'object') return null
  if (body.enabled === true || body.enabled === false) return body.enabled
  return null
}

// db.isAdmin reads private.is_admin() for this caller. It runs before any
// Stripe call and before the Beta flag is written. Turning Beta off then
// moves unlocked subscriptions, and beta_enabled is set false only after
// that finishes, so a Stripe failure leaves Beta on and can be retried.
export async function setBetaMode(input) {
  assertStripeKeyAllowed(input.secretKey, input.testMode)
  const db = input.db
  if (!db || typeof db.isAdmin !== 'function' || typeof db.applyMode !== 'function') {
    throw new BillingError('Beta pricing could not be changed.', 500)
  }
  const admin = await db.isAdmin()
  if (admin !== true) {
    throw new BillingError('Only the admin can change Beta pricing.', 403)
  }
  const enabled = input.enabled
  if (enabled !== true && enabled !== false) {
    throw new BillingError('Choose Beta on or off.', 400)
  }
  if (enabled === true) {
    await db.applyMode(true)
    return { status: 200, body: { beta_enabled: true, moved: 0 } }
  }
  const moved = await moveUnlockedOffBeta(input.stripe, input.db)
  await db.applyMode(false)
  return { status: 200, body: { beta_enabled: false, moved: moved } }
}

export { metaUser }
