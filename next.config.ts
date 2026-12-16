import type { NextConfig } from "next";

/**
 * Content-Security-Policy.
 *
 * Deliberately pragmatic rather than nonce-strict: the app ships inline
 * scripts it does not control the timing of (next-themes' no-flash theme
 * setter, the JSON-LD block in the root layout) and inline styles
 * throughout, so `script-src`/`style-src` allow `'unsafe-inline'`. That
 * means the CSP is not the primary XSS defense here — React's escaping is —
 * but the directives that *don't* need a nonce still carry real weight:
 * `frame-ancestors 'none'` blocks clickjacking, `object-src 'none'` kills
 * plugin/embed vectors, `base-uri 'self'` stops base-tag hijacking, and
 * `form-action 'self'` keeps form posts on-origin. A nonce-based tightening
 * of `script-src` is a sensible follow-up, but it needs middleware wiring
 * and per-page verification, so it is intentionally not bundled here.
 *
 * `img-src` allows https: so Google OAuth avatars (googleusercontent.com)
 * and the data:/blob: URIs the canvas backgrounds and OG mark produce all
 * load; `connect-src 'self'` because the client makes no cross-origin
 * fetches (fonts are self-hosted via next/font).
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Force HTTPS for two years including subdomains. No `preload` yet — that
  // is a hard-to-reverse commitment to submit to the browser preload list,
  // and worth doing deliberately once the domain setup is settled.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // Redundant with frame-ancestors above for modern browsers, kept for
  // older ones that ignore CSP framing.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The camera is for the live ID scan only; the browser still asks first.
  // Allowed site-wide because this header is fixed by whichever page loaded
  // first: someone arriving through /login would otherwise be blocked.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

// Read from disk at run time by src/server/services/identity-engine.ts, so
// the bundler can't see that they're needed.
const identityEngineFiles = [
  "./node_modules/@vladmandic/face-api/model/{ssd_mobilenetv1,face_landmark_68,face_recognition}_model*",
  "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
  // The ID reader: its models, the native engine, and the portable one it falls back to.
  "./models/ocr/*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/{libonnxruntime.so.1,onnxruntime_binding.node}",
  "./node_modules/onnxruntime-web/dist/ort.node.min.*js",
  "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{mjs,wasm}",
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@vladmandic/face-api", "@tensorflow/tfjs", "@tensorflow/tfjs-backend-wasm", "onnxruntime-node", "onnxruntime-web", "sharp"],
  outputFileTracingIncludes: {
    "/trainer/verification": identityEngineFiles,
    // The phone link, /scan/[token]. Brackets would be read as a pattern.
    "/scan/*": identityEngineFiles,
    "/admin/identity": identityEngineFiles,
  },
  // The ID photos and face scan, shrunk in the browser first. Vercel itself refuses
  // anything over 4.5MB, so a higher number here would not help.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Never needed at run time; they only use up the 250MB a function may hold.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/**/*.map",
      // Prisma's engines for edge runtimes and other databases; this app uses the native one.
      "./node_modules/@prisma/client/runtime/*.wasm-base64.*",
      // Browser builds of the ID reader's fallback engine.
      "./node_modules/onnxruntime-web/dist/ort.{all,webgl,webgpu,jspi,bundle,wasm,min}*",
      "./node_modules/onnxruntime-web/dist/ort.{js,mjs}",
      "./node_modules/onnxruntime-web/dist/*.{jsep,jspi,asyncify}.*",
      "./node_modules/onnxruntime-node/bin/**/*{cuda,tensorrt}*",
      "./node_modules/@img/*musl*/**",
    ],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The ID text reader is a WebAssembly worker. A worker runs under the
      // policy on its own response, so only these files need the allowance.
      {
        source: "/vendor/identity/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'") },
          { key: "Cache-Control", value: "public, max-age=604800" },
        ],
      },
    ];
  },
};

export default nextConfig;
