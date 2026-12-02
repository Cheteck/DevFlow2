/**
 * Configuration du projet MosaiX.
 *
 * Le moteur `@mosaix/server` lit ce fichier pour piloter le kernel HTTP
 * (port, hôte, timeout, CSP). La CSP est déclarée ici, côté projet, car le
 * Shell est le seul à savoir quelles ressources externes ses pages chargent
 * (Tailwind Play CDN, Google Fonts, Material Symbols).
 */
export default {
  name: "mosaix-dev",
  port: 3000,
  host: "0.0.0.0",
  requestTimeoutMs: 30000,
  csp: {
    defaultSrc: ["'self'"],
    scriptSrc: [
      "'self'",
      "'unsafe-inline'",
      "'unsafe-eval'",
      "https://cdn.tailwindcss.com",
    ],
    styleSrc: [
      "'self'",
      "'unsafe-inline'",
      "https://fonts.googleapis.com",
    ],
    fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
    imgSrc: ["'self'", "data:", "https:"],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'"],
  },
};
