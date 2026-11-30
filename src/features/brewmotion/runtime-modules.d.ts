declare module "*.mjs" {
  export class ManualPourPracticeEngine {
    constructor(options: { events: Array<Record<string, unknown>>; totalWaterG: number; flowMode?: string });
    setFlowRate(value: number): void;
    setDropHeightCm(value: number): void;
    setPouring(enabled: boolean): void;
    setPointer(x: number, z: number): void;
    advance(options?: { dt?: number; elapsedSec?: number; playing?: boolean }): unknown;
    snapshot(elapsedSec?: number): unknown;
    reset(): unknown;
  }

  export class StaticSceneRenderer {
    constructor(options: {
      canvas: HTMLCanvasElement;
      dripper?: string;
      practiceEngine?: ManualPourPracticeEngine;
      onPracticeUpdate?: (practice: {
        manualWater: number;
        totalWaterG: number;
        scores: { path: number; flow: number; water: number; total: number };
      }) => void;
      getFrameState?: () => Readonly<Record<string, unknown>> | null;
      onStatus?: (status: { status: string; reason?: string; error?: Error }) => void;
    });
    mount(): this;
    dispose(): boolean;
    setManualPourMode(enabled: boolean): boolean;
    resetPractice(): unknown;
    setManualFlowRate(value: number): void;
    setManualDropHeight(value: number): void;
    setAudioEnabled(enabled: boolean): boolean;
    setDripper(type: string): boolean;
  }
}
