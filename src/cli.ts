import { readFileSync } from "fs";
import { config } from "./config";
import { knownPostIds, uploadMedia } from "./cloudinary";
import { download, scrapeLatest } from "./scraper";

async function main() {
  const usernames: string[] = JSON.parse(readFileSync("usernames.json", "utf8")).map((u: string) => u.replace(/^@/, "").toLowerCase());
  const scraped = await scrapeLatest(usernames, config.maxPostsPerRun);
  let failed = 0;
  let uploaded = 0;

  for (const username of usernames) {
    try {
      const known = await knownPostIds(username);
      const found = scraped.get(username) ?? [];
      const fresh = found.filter((p) => !known.has(p.id));
      console.log(`@${username}: ${found.length} posts mile, ${found.length - fresh.length} pehle se Cloudinary me, ${fresh.length} naye`);

      for (const post of fresh) {
        for (const [index, m] of post.media.entries()) {
          const buffer = await download(m.url, m.fallback, m.token);
          await uploadMedia(buffer, { username, postId: post.id, index, type: m.type, caption: post.caption, createdAt: post.createdAt });
        }
        uploaded++;
      }
      console.log(`@${username}: ${fresh.length} naye post upload hue`);
    } catch (err) {
      failed++;
      const cause = (err as any).cause;
      console.error(`@${username}: ${(err as Error).message}${cause ? ` [${cause.code ?? cause.message}]` : ""}`);
    }
  }

  // ek-aadh user fail ho to job red na ho; sirf tab fail jab kuch bhi upload na hua ho
  process.exit(failed && !uploaded ? 1 : 0);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});