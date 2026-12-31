/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true, // double-mounts effects in dev: proves connection cleanup is correct
  output: 'standalone', // small self-contained server output for Docker / Node hosting
};
export default nextConfig;
