import { NextRequest } from 'next/server'
import { verifyAdmin, getServiceClient } from '@/lib/crawlerUtils'

export const maxDuration = 30

const BUCKET = 'profile-backgrounds'

/** Ensure the bucket exists (idempotent). */
async function ensureBucket() {
  const supabase = getServiceClient()
  if (!supabase) return
  const { error } = await supabase.storage.createBucket(BUCKET, {
    public: true,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    fileSizeLimit: 10 * 1024 * 1024, // 10 MB
  })
  // Ignore "already exists" — that's the happy path on subsequent calls
  if (error && !error.message.toLowerCase().includes('already exist')) {
    console.error('[profile-backgrounds] bucket create error:', error.message)
  }
}

function getPublicUrl(supabase: ReturnType<typeof getServiceClient>, name: string): string {
  const { data } = supabase!.storage.from(BUCKET).getPublicUrl(name)
  return data.publicUrl
}

/** GET — list all images in the bucket. */
export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!await verifyAdmin(token)) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  await ensureBucket()

  const { data, error } = await supabase.storage.from(BUCKET).list('', {
    limit: 200,
    offset: 0,
    sortBy: { column: 'created_at', order: 'desc' },
  })
  if (error) return Response.json({ error: error.message }, { status: 500 })

  const images = (data ?? [])
    .filter(f => f.name !== '.emptyFolderPlaceholder')
    .map(f => ({
      name: f.name,
      size: f.metadata?.size as number | undefined,
      createdAt: f.created_at,
      publicUrl: getPublicUrl(supabase, f.name),
    }))

  return Response.json({ images })
}

/** POST — upload a new image (multipart/form-data, field "file"). */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!await verifyAdmin(token)) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  await ensureBucket()

  const form = await req.formData()
  const file = form.get('file') as File | null
  if (!file) return Response.json({ error: 'No file provided' }, { status: 400 })

  const allowed = ['image/jpeg', 'image/png', 'image/webp']
  if (!allowed.includes(file.type)) {
    return Response.json({ error: 'Only JPEG, PNG, and WebP images are allowed' }, { status: 400 })
  }

  const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg'
  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]/gi, '-').slice(0, 60)
  const fileName = `${baseName}-${Date.now()}.${ext}`

  const bytes = await file.arrayBuffer()
  const { error } = await supabase.storage.from(BUCKET).upload(fileName, bytes, {
    contentType: file.type,
    upsert: false,
  })
  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({
    name: fileName,
    publicUrl: getPublicUrl(supabase, fileName),
  })
}

/** DELETE — remove an image by name (?name=filename). */
export async function DELETE(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!await verifyAdmin(token)) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const name = new URL(req.url).searchParams.get('name')
  if (!name) return Response.json({ error: 'name is required' }, { status: 400 })

  const { error } = await supabase.storage.from(BUCKET).remove([name])
  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({ ok: true })
}
