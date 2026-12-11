const API = "https://api.brightdata.com/datasets/v3";
const DATASET = "gd_m7n5v2gq296pex2f5m"; // Bright Data: TikTok "Posts by Profile Fast API"

export interface ScrapedPost {
  id: string;
  caption: string;
  createdAt: string; // ISO
  media: { type: "video" | "image"; url: string; fallback?: string; token?: string }[];
}

const headers = () => ({ Authorization: `Bearer ${process.env.BRIGHTDATA_API_KEY}`, "Content-Type": "application/json" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mmddyyyy = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}-${d.getUTCFullYear()}`;

/** Bright Data ek hi request me saare usernames ke latest posts deta hai. Result: username -> posts (newest first). */
export async function scrapeLatest(usernames: string[], perUser: number): Promise<Map<string, ScrapedPost[]>> {
  if (!process.env.BRIGHTDATA_API_KEY) throw new Error("BRIGHTDATA_API_KEY set nahi hai");

  // Sirf pichhle 2 din ke posts maango, taake free records (5,000/mahina) purane posts pe zaya na hon.
  // Cloudinary me jo pehle se hain unhe cli.ts skip kar deta hai.
  const day = 86_400_000;
  const lookbackDays = Number(process.env.LOOKBACK_DAYS ?? 2); // pehli baar test ke liye 30 kar do
  const body = {
    input: usernames.map((u) => ({
      url: `https://www.tiktok.com/@${u}`,
      num_of_posts: perUser,
      start_date: mmddyyyy(new Date(Date.now() - lookbackDays * day)),
      end_date: mmddyyyy(new Date(Date.now() + day)),
    })),
  };

  const res = await fetch(`${API}/scrape?dataset_id=${DATASET}&format=json&include_errors=true`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });

  let items: any[];
  if (res.status === 200) {
    items = await res.json();
  } else if (res.status === 202) {
    // 1 minute se zyada laga: snapshot ban gaya hai, tayyar hone tak poll karo
    const { snapshot_id } = await res.json();
    items = await waitForSnapshot(snapshot_id);
  } else {
    throw new Error(`Bright Data ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  const rows = Array.isArray(items) ? items : [];
  const errors = rows.filter((r) => r.error || r.error_code);
  console.log(`[brightdata] ${rows.length} rows, ${errors.length} errors, ${rows.filter((r) => r.video_url).length} me video_url`);
  if (errors[0]) console.log("[brightdata] pehla error:", JSON.stringify(errors[0]).slice(0, 300));
  const sample = rows.find((r) => r.video_url);
  if (sample) console.log(`[brightdata] video row fields: ${Object.keys(sample).join(", ")}\n[brightdata] video_url host: ${new URL(sample.video_url).host}, profile_username=${sample.profile_username}`);

  const byUser = new Map<string, ScrapedPost[]>();
  for (const it of rows) {
    // profile_username display name hota hai (jaise "ABEERA♥️🦋"), asli handle profile_url me hai
    const handle = String(it.profile_url ?? it.input?.url ?? "").match(/@([^/?#]+)/)?.[1];
    const user = handle ? decodeURIComponent(handle).toLowerCase() : "";
    if (!user || !it.post_id) continue; // error rows skip

    const images: string[] = (Array.isArray(it.carousel_images) ? it.carousel_images : [])
      .map((c: any) => (typeof c === "string" ? c : c?.url ?? c?.image_url))
      .filter(Boolean);
    const media: ScrapedPost["media"] = images.length
      ? images.map((url) => ({ type: "image", url }))
      : it.video_url
        ? [{ type: "video", url: it.video_url, fallback: it.cdn_url, token: it.tt_chain_token }]
        : [];
    if (!media.length) continue;

    const post: ScrapedPost = { id: String(it.post_id), caption: it.description ?? "", createdAt: it.create_time ?? new Date().toISOString(), media };
    byUser.set(user, [...(byUser.get(user) ?? []), post]);
  }

  for (const posts of byUser.values()) posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return byUser;
}

async function waitForSnapshot(id: string): Promise<any[]> {
  for (let i = 0; i < 60; i++) {
    await sleep(10_000);
    const res = await fetch(`${API}/snapshot/${id}?format=json`, { headers: headers() });
    if (res.status === 200) return res.json();
    if (res.status !== 202) throw new Error(`Bright Data snapshot ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  throw new Error("Bright Data snapshot time par tayyar nahi hua");
}

export async function download(url: string, fallback?: string, token?: string): Promise<Buffer> {
  try {
    return await fetchBuffer(url, token);
  } catch (err) {
    if (!fallback) throw err;
    return fetchBuffer(fallback, token);
  }
}

async function fetchBuffer(url: string, token?: string): Promise<Buffer> {
  // TikTok CDN plain request ko 403 deta hai, isliye normal browser jaise headers
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      Referer: "https://www.tiktok.com/",
      // webapp CDN URL ko ye cookie chahiye (Bright Data isay output me deta hai)
      ...(token ? { Cookie: `tt_chain_token=${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`download failed ${res.status} (${new URL(url).host})`);
  return Buffer.from(await res.arrayBuffer());
}