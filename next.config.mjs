/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Old Vite env name (VITE_GOOGLE_CLIENT_ID) keeps working if it is already set in Vercel.
  env: {
    NEXT_PUBLIC_GOOGLE_CLIENT_ID:
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
      process.env.VITE_GOOGLE_CLIENT_ID ||
      process.env.GOOGLE_CLIENT_ID ||
      '',
  },
  async rewrites() {
    return [
      // Legacy PHP-style login URLs from the old deployment
      { source: '/admin/react-login.php', destination: '/api/admin/login' },
    ];
  },
};

export default nextConfig;
