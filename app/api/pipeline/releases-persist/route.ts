import { NextRequest } from 'next/server'

export const maxDuration = 60

export async function POST(_req: NextRequest) {
  return Response.json({ error: 'Releases pipeline persist not yet implemented.' }, { status: 501 })
}
