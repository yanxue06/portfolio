/* visits + clicks as immutable event blobs. vercel blob overwrites are
   eventually consistent (~60s window), so a read-modify-write counter
   rolls itself backwards under any concurrency — verified, not theory.
   unique-key puts never conflict, and a list() only ever lags the truth,
   never regresses it.

   the hobby plan allows 2,000 puts + lists a month, and going over takes
   the whole store away for 30 days. so the page only lists the likes, the
   one total it shows, and beacons list nothing since nobody reads the reply. */
import { list, put } from '@vercel/blob'

/* click + like events carry their batch size in the name: c/<n>-<uuid> */
async function total(prefix: 'v/' | 'c/' | 'l/') {
  let sum = 0
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    for (const b of page.blobs) {
      sum += prefix === 'v/' ? 1 : parseInt(b.pathname.slice(2), 10) || 0
    }
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return sum
}

/* /api/hits is all three totals, for looking at by hand. the page asks for
   ?k=like */
export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('k') === 'like') {
    return Response.json({ likes: await total('l/') })
  }
  return Response.json({
    visits: await total('v/'),
    clicks: await total('c/'),
    likes: await total('l/'),
  })
}

export async function POST(req: Request) {
  const params = new URL(req.url).searchParams
  const kind = params.get('k')
  /* cap n so a hand-rolled request can't jump the counter by millions */
  const n = Math.min(Math.max(parseInt(params.get('n') ?? '1', 10) || 1, 1), 200)
  const key =
    kind === 'click' ? `c/${n}-${crypto.randomUUID()}`
    : kind === 'like' ? `l/${n}-${crypto.randomUUID()}`
    : `v/${crypto.randomUUID()}`
  await put(key, '1', { access: 'public', addRandomSuffix: false })

  if (kind === 'click' || kind === 'like') return new Response(null, { status: 204 })
  return Response.json({ likes: await total('l/') })
}
