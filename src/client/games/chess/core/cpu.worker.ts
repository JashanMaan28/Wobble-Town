import { handleCpuRequest, type CpuRequest, type CpuResponse } from './cpuTasks';

// The CPU off the main thread. Start it with
// `new Worker(new URL('./core/cpu.worker.ts', import.meta.url), { type: 'module' })`, post a CpuRequest, get a
// CpuResponse with the same id back. One request at a time is answered in order.

interface WorkerScope {
    onmessage: ((e: MessageEvent<CpuRequest>) => void) | null;
    postMessage(message: CpuResponse): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
    scope.postMessage(handleCpuRequest(e.data));
};
