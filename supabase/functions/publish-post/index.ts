// POST { post_id, format?: "carousel" | "reel" }
// Carousel (default): publishes rendered image_urls to Instagram.
// Reel: publishes the Remotion MP4 at reel_url as an Instagram Reel.
// Atomically claims carousel posts (status -> publishing) so double clicks can't double-post.
import { adminClient, callerId, HttpError, json, serve } from "../_shared/common.ts";
import { igClientFromEnv } from "../_shared/instagram.ts";

const PUBLISHABLE = ["pending_review", "approved", "failed"];

serve(async (req) => {
  const userId = await callerId(req);
  const body = await req.json().catch(() => ({}));
  const post_id = body?.post_id as string | undefined;
  const format = body?.format === "reel" ? "reel" : "carousel";
  if (!post_id) throw new HttpError(400, "post_id required");

  const db = adminClient();
  const { data: post } = await db.from("social_posts").select("*").eq("id", post_id).single();
  if (!post) throw new HttpError(404, "Post not found");

  if (format === "reel") {
    return await publishReel(db, post, post_id);
  }
  return await publishCarousel(db, post, post_id, userId);
});

async function publishReel(
  db: ReturnType<typeof adminClient>,
  post: Record<string, unknown>,
  post_id: string,
) {
  if (post.reel_media_id) throw new HttpError(409, "Reel already published");
  if (!post.reel_url) throw new HttpError(400, "Build the reel first");
  if (post.reel_status !== "ready" && post.reel_status !== "failed") {
    throw new HttpError(409, `Reel is ${post.reel_status ?? "not built"}; can't publish`);
  }

  const ig = igClientFromEnv();
  let containerId: string | null = null;
  try {
    await db.from("social_posts").update({ reel_error: null }).eq("id", post_id);

    containerId = await ig.create({
      media_type: "REELS",
      video_url: String(post.reel_url),
      caption: (post.caption as string | null) ?? "",
      share_to_feed: "false",
    });
    // Video processing is slower than image carousels.
    await ig.waitUntilReady(containerId, 5 * 60_000);
    const mediaId = await ig.publish(containerId);
    const permalink = await ig.permalink(mediaId).catch(() => null);

    const { data: done } = await db
      .from("social_posts")
      .update({
        reel_status: "published",
        reel_media_id: mediaId,
        reel_permalink: permalink,
        reel_error: null,
      })
      .eq("id", post_id)
      .select()
      .single();

    return json({
      post_id,
      format: "reel",
      reel_media_id: mediaId,
      reel_permalink: permalink,
      post: done,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db
      .from("social_posts")
      .update({
        reel_status: "ready",
        reel_error: `Publish failed: ${msg}`,
      })
      .eq("id", post_id);
    throw new HttpError(502, `Reel publish failed: ${msg}`);
  }
}

async function publishCarousel(
  db: ReturnType<typeof adminClient>,
  post: Record<string, unknown>,
  post_id: string,
  userId: string | null,
) {
  if (post.ig_media_id) throw new HttpError(409, "Already published");
  const urls = post.image_urls as string[] | null;
  if (!urls?.length) throw new HttpError(400, "Render the post first");
  if (urls.length > 10) throw new HttpError(400, "Instagram carousels max out at 10 images");

  const { data: claimed } = await db
    .from("social_posts")
    .update({
      status: "publishing",
      error: null,
      approved_by: (post.approved_by as string | null) ?? userId,
      approved_at: (post.approved_at as string | null) ?? new Date().toISOString(),
    })
    .eq("id", post_id)
    .in("status", PUBLISHABLE)
    .select()
    .maybeSingle();
  if (!claimed) throw new HttpError(409, `Post is ${post.status}; can't publish`);

  const ig = igClientFromEnv();
  let containerId: string | null = null;
  try {
    const caption = (post.caption as string | null) ?? "";
    if (urls.length === 1) {
      containerId = await ig.create({ image_url: urls[0], caption });
    } else {
      const children: string[] = [];
      for (const url of urls) {
        children.push(await ig.create({ image_url: url, is_carousel_item: "true" }));
      }
      for (const c of children) await ig.waitUntilReady(c);
      containerId = await ig.create({
        media_type: "CAROUSEL",
        children: children.join(","),
        caption,
      });
    }
    await ig.waitUntilReady(containerId);
    const mediaId = await ig.publish(containerId);
    const permalink = await ig.permalink(mediaId).catch(() => null);

    const { data: done } = await db
      .from("social_posts")
      .update({
        status: "published",
        ig_container_id: containerId,
        ig_media_id: mediaId,
        permalink,
        published_at: new Date().toISOString(),
        error: null,
      })
      .eq("id", post_id)
      .select()
      .single();

    return json({
      post_id,
      format: "carousel",
      ig_media_id: mediaId,
      permalink,
      post: done,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db
      .from("social_posts")
      .update({
        status: "failed",
        ig_container_id: containerId,
        error: `Publish failed: ${msg}`,
      })
      .eq("id", post_id);
    throw new HttpError(502, `Publish failed: ${msg}`);
  }
}
