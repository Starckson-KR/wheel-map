import { makeFlowSet } from './flows'
import type { FlowFile, FlowSet } from './flows'

// 질문 흐름 묶음(data/flows)은 첫 화면 번들에 넣지 않고, 대화에서 처음 필요할 때 불러온다(knowledgeData.ts와 같은 방식).
const LOADERS: (() => Promise<{ default: unknown }>)[] = [
  () => import('../../../data/flows/hospital.json'),
  () => import('../../../data/flows/mobility.json'),
  () => import('../../../data/flows/report.json'),
  () => import('../../../data/flows/benefits-apply.json'),
  () => import('../../../data/flows/bus.json'),
  () => import('../../../data/flows/weather.json'),
]

let loaded: Promise<FlowSet> | null = null
export function loadFlows(): Promise<FlowSet> {
  if (!loaded) {
    loaded = Promise.all(LOADERS.map((l) => l())).then((mods) => makeFlowSet(mods.map((m) => m.default as FlowFile)))
    loaded.catch(() => {
      loaded = null // 실패하면 다음에 다시 시도
    })
  }
  return loaded
}
