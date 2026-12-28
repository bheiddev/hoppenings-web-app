import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const BUCKET = 'profile-backgrounds'

export type GenerateEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'done'; imageUrl: string }
  | { type: 'error'; message: string }

async function verifyAdmin(token: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return false
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return false
  const admin = getSupabaseAdmin()
  if (!admin) return false
  const { data: profile } = await admin.from('profiles').select('admin').eq('id', user.id).single()
  return Boolean(profile?.admin)
}

function detectMediaType(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  return 'image/webp'
}

/** Download an image URL as a Buffer. */
async function fetchImageBuffer(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

/** Use Claude vision to analyze up to 5 existing images and return a style description. */
async function analyzeStyle(
  buffers: Buffer[],
  anthropic: Anthropic,
  onLog: (text: string) => void,
): Promise<string> {
  if (buffers.length === 0) {
    onLog('No existing images — using default style.')
    return (
      'Bold, atmospheric digital illustration with rich saturated colors. ' +
      'Painterly but graphic, strong sense of place, cinematic lighting. ' +
      'Wide landscape orientation suited for a mobile app profile background.'
    )
  }

  onLog(`Sending ${buffers.length} existing image(s) to Claude for style analysis…`)

  const content: Anthropic.ContentBlockParam[] = []
  for (let i = 0; i < buffers.length; i++) {
    content.push({ type: 'text', text: `Image ${i + 1}:` })
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: detectMediaType(buffers[i]),
        data: buffers[i].toString('base64'),
      },
    })
  }
  content.push({
    type: 'text',
    text:
      `These ${buffers.length} image(s) are existing profile background images for a craft brewery app called Hoppenings. ` +
      `Analyze their consistent visual style and describe it in a single dense paragraph (3–5 sentences) ` +
      `that could be used as a prefix in an image generation prompt to produce a new image in the exact same style. ` +
      `Focus on these aspects in order of importance:\n` +
      `1. COMPOSITIONAL RESTRAINT — count the distinct subjects/elements in each image. If images consistently show 1–2 focal subjects with minimal supporting detail, state that explicitly (e.g. "single dominant subject", "two elements max"). This is critical — the new image must match this complexity level exactly.\n` +
      `2. Art style (illustration, photo, painterly, etc.) and any rendering technique\n` +
      `3. Color palette — dominant hues, saturation level, contrast, mood\n` +
      `4. Framing and negative space — how much empty/background space vs. subject fill\n` +
      `5. Lighting quality and direction\n` +
      `6. Any distinctive textures or treatments\n\n` +
      `Be specific and actionable. Do NOT include subjective praise or filler — just dense style facts. ` +
      `Pay special attention to what is NOT in the images (clutter, crowds, multiple competing subjects) so the generation prompt explicitly avoids adding them.`,
  })

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 600,
    messages: [{ role: 'user', content }],
  })

  const styleDesc = response.content[0]?.type === 'text' ? response.content[0].text.trim() : ''
  onLog(`  Style extracted (${styleDesc.length} chars)`)
  return styleDesc
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { prompt } = (await req.json()) as { prompt?: string }
  if (!prompt?.trim()) return Response.json({ error: 'prompt is required' }, { status: 400 })

  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'ANTHROPIC_API_KEY not set' }, { status: 500 })
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: 'OPENAI_API_KEY not set' }, { status: 500 })

  const admin = getSupabaseAdmin()
  if (!admin) return Response.json({ error: 'Admin client unavailable' }, { status: 500 })

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: GenerateEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY!, timeout: 240_000 })

        // 1. Load up to 5 existing images from the bucket
        send({ type: 'text', text: 'Loading existing profile backgrounds…', level: 'normal' })
        const { data: files } = await admin.storage.from(BUCKET).list('', {
          limit: 100,
          sortBy: { column: 'created_at', order: 'desc' },
        })

        const recentFiles = (files ?? []).filter(f => f.name !== '.emptyFolderPlaceholder').slice(0, 5)
        send({ type: 'text', text: `  Found ${recentFiles.length} existing image(s)`, level: 'muted' })

        // 2. Download them
        const buffers: Buffer[] = []
        for (const file of recentFiles) {
          const { data: { publicUrl } } = admin.storage.from(BUCKET).getPublicUrl(file.name)
          const buf = await fetchImageBuffer(publicUrl)
          if (buf) buffers.push(buf)
        }
        send({ type: 'text', text: `  Downloaded ${buffers.length} image(s) for style analysis`, level: 'muted' })

        // 3. Claude analyzes style
        const styleDesc = await analyzeStyle(buffers, anthropic, (t) => send({ type: 'text', text: t, level: 'muted' }))

        // 4. Build the generation prompt
        const fullPrompt =
          `${styleDesc}\n\n` +
          `New subject: ${prompt.trim()}. ` +
          `Wide landscape format, designed as a mobile app profile background. ` +
          `Strictly match the compositional restraint described above — do NOT add extra subjects, background figures, props, or decorative elements beyond what is described. ` +
          `If the style calls for a single focal subject, show only that. Keep the scene simple and uncluttered.`

        send({ type: 'text', text: 'Generating image with DALL-E…', level: 'normal' })

        // 5. Generate with gpt-image-2.6-flare
        const gen = await openai.images.generate({
          model: 'gpt-image-2.6-flare' as 'dall-e-3',
          prompt: fullPrompt,
          n: 1,
          size: '1536x1024' as never,
        })

        const b64 = gen.data?.[0]?.b64_json
        const imgUrl = gen.data?.[0]?.url
        if (!b64 && !imgUrl) { send({ type: 'error', message: 'No image returned from OpenAI' }); return }

        const pngBuffer = b64
          ? Buffer.from(b64, 'base64')
          : Buffer.from(await (await fetch(imgUrl!, { signal: AbortSignal.timeout(30_000) })).arrayBuffer())
        send({ type: 'text', text: 'Converting to WebP…', level: 'muted' })
        const imgBuffer = await sharp(pngBuffer).webp({ quality: 90 }).toBuffer()
        send({ type: 'text', text: 'Uploading to storage…', level: 'normal' })

        // 6. Upload to profile-backgrounds bucket
        const slug = prompt.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
        const filename = `ai-${slug}-${Date.now()}.webp`
        const { error: uploadErr } = await admin.storage.from(BUCKET).upload(filename, imgBuffer, {
          contentType: 'image/webp',
          upsert: false,
        })
        if (uploadErr) { send({ type: 'error', message: `Upload failed: ${uploadErr.message}` }); return }

        const { data: { publicUrl } } = admin.storage.from(BUCKET).getPublicUrl(filename)

        send({ type: 'text', text: 'Done! Image saved to gallery.', level: 'success' })
        send({ type: 'done', imageUrl: publicUrl })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
