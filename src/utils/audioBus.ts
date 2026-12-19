// Shared audio graph handles so visualisers and modules can read the analyser.
export interface AudioBus {
  ctx: AudioContext | null
  analyser: AnalyserNode | null
}

export const audioBus: AudioBus = { ctx: null, analyser: null }
