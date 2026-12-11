import "dotenv/config";

export const config = {
  clientApiKey: process.env.CLIENT_API_KEY ?? "",
  corsOrigins: process.env.CORS_ORIGINS ?? "*",
  maxPostsPerRun: Number(process.env.MAX_POSTS_PER_RUN ?? 5),
  folder: "tiktok",
};
