import type { MuseApi } from '@shared/ipcChannels'

declare global {
  interface Window {
    muse: MuseApi
  }
}

export {}
