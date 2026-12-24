import { NextRequest } from 'next/server'

export const maxDuration = 120

export async function POST(_req: NextRequest) {
  return Response.json({ error: 'Releases pipeline enrich not yet implemented.' }, { status: 501 })
}
