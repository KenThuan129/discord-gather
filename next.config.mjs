const staticDemo = process.env.NEXT_PUBLIC_STATIC === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  // GitHub Pages: plain files, served under /<repo-name>
  ...(staticDemo && {
    output: "export",
    basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
    trailingSlash: true,
  }),
};
export default nextConfig;
