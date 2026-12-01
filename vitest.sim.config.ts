// `npm run sim`: the full-campaign simulation (slow; not part of `npm test`).
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["src/sim/**/*.sim.ts"], testTimeout: 600_000 } });
