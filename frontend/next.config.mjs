// STATIC_EXPORT=true  -> plain static files in ./out (GitHub Pages); BASE_PATH is the repo sub-path, e.g. /tradefeed
// otherwise           -> 'standalone' server output for Docker / Node hosting
const staticExport = process.env.STATIC_EXPORT === 'true';
const basePath = process.env.BASE_PATH || '';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true, // double-mounts effects in dev: proves connection cleanup is correct
  output: staticExport ? 'export' : 'standalone',
  ...(staticExport ? { basePath, assetPrefix: basePath || undefined, trailingSlash: true, images: { unoptimized: true } } : {}),
};
export default nextConfig;
