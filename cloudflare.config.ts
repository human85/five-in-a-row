import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

const name = 'luozi-gomoku'

export default defineConfig({
  worker: {
    name,
    entrypoint,
    compatibilityDate: '2026-12-02',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    previewUrls: false,
    observability: { enabled: true, traces: { enabled: true } },
    env: {
      ROOMS: bindings.durableObject({ worker: name, exportName: 'GomokuRoom' }),
    },
    exports: {
      GomokuRoom: exports.durableObject({ storage: 'sqlite' }),
    },
  },
})
