import { v2 as cloudinary } from "cloudinary";
import { config } from "./config";

cloudinary.config({ secure: true }); // credentials CLOUDINARY_URL se aate hain

export type MediaType = "video" | "image";

export interface Post {
  id: string;
  username: string;
  caption: string;
  createdAt: string;
  media: { type: MediaType; url: string; thumbnail: string }[];
}

// Cloudinary context ke liye safe text: ek line, emoji na kate, lone surrogates na hon
const cleanCaption = (s: string) =>
  Array.from(s.replace(/\s+/g, " ").trim())
    .slice(0, 300)
    .join("")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");

const userTag = (username: string) => `tt_${username.replace(/\W/g, "_")}`;

export function uploadMedia(
  buffer: Buffer,
  o: { username: string; postId: string; index: number; type: MediaType; caption: string; createdAt: string }
) {
  const suffix = o.index === 0 ? "" : `_${o.index}`;
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          public_id: `${config.folder}/${o.username}/${o.postId}${suffix}`,
          asset_folder: `${config.folder}/${o.username}`, // dynamic-folder accounts me Media Library ka folder yahi banata hai
          resource_type: o.type,
          overwrite: false,
          tags: [userTag(o.username)],
          context: { postId: o.postId, index: String(o.index), caption: cleanCaption(o.caption), createdAt: o.createdAt },
        },
        (err, res) => (err || !res ? reject(err) : resolve(res))
      )
      .end(buffer);
  });
}

/** Ek user ki uploaded media, newest first. Cloudinary hi hamara database hai. */
async function searchUser(username: string, limit: number, cursor?: string) {
  const q = cloudinary.search
    .expression(`tags=${userTag(username)}`)
    .sort_by("created_at", "desc")
    .max_results(limit)
    .with_field("context");
  if (cursor) q.next_cursor(cursor);
  return q.execute();
}

/** Frontend ke liye: media ko postId ke hisab se group karke Post list deta hai. */
export async function listPosts(username: string, limit = 20, cursor?: string) {
  const r = await searchUser(username, Math.min(limit * 3, 100), cursor);
  const posts = new Map<string, Post>();

  for (const a of r.resources) {
    const c = a.context?.custom ?? {};
    const id: string = c.postId ?? a.public_id.split("/").pop();
    const post: Post = posts.get(id) ?? { id, username, caption: c.caption ?? "", createdAt: c.createdAt ?? a.created_at, media: [] };
    post.media.push({
      type: a.resource_type,
      url: a.secure_url,
      thumbnail: a.resource_type === "video" ? a.secure_url.replace(/\.\w+$/, ".jpg") : a.secure_url,
    });
    posts.set(id, post);
  }

  return { items: [...posts.values()].slice(0, limit), nextCursor: r.next_cursor ?? null };
}

/** Sync ke liye: jo postIds pehle se Cloudinary me hain. */
export async function knownPostIds(username: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let cursor: string | undefined;
  do {
    const r = await searchUser(username, 100, cursor);
    for (const a of r.resources) ids.add(a.context?.custom?.postId ?? a.public_id.split("/").pop()?.split("_")[0]);
    cursor = r.next_cursor;
  } while (cursor);
  return ids;
}
