import { ReplayPlayer } from './replayPlayer';
import { ReplayRecorder } from './replayRecorder';
import { ReplayStorage } from './replayStorage';
import { ReplayMetadata, ReplayRecording, ReplaySaveResult } from './replayTypes';

/**
 * Centralized façade coordinating ReplayRecorder, ReplayStorage (IndexedDB), and ReplayPlayer.
 * Mirrors the MatchStatisticsManager singleton convention inside PROJECT: LAST ZONE.
 */
export class ReplayManager {
  public readonly recorder: ReplayRecorder;
  public readonly storage: ReplayStorage;
  public readonly player: ReplayPlayer;
  private lastSaveResult: ReplaySaveResult | null = null;

  constructor(options?: { useMemoryStorage?: boolean; maxUnprotectedReplays?: number }) {
    this.recorder = new ReplayRecorder();
    this.storage = new ReplayStorage({
      useMemoryOnly: options?.useMemoryStorage,
      maxUnprotectedReplays: options?.maxUnprotectedReplays,
    });
    this.player = new ReplayPlayer();
  }

  public getLastSaveResult(): ReplaySaveResult | null {
    return this.lastSaveResult;
  }

  public async finalizeAndSave(params: Parameters<ReplayRecorder['finalize']>[0]): Promise<{
    recording: ReplayRecording | null;
    saveResult: ReplaySaveResult;
  }> {
    const recording = this.recorder.finalize(params);
    if (!recording) {
      const fail: ReplaySaveResult = {
        ok: false,
        error: 'No active replay recording to finalize.',
        approxBytes: 0,
        prunedCount: 0,
      };
      this.lastSaveResult = fail;
      return { recording: null, saveResult: fail };
    }

    const saveResult = await this.storage.saveReplay(recording);
    this.lastSaveResult = saveResult;
    return { recording, saveResult };
  }

  public async listReplays(): Promise<ReplayMetadata[]> {
    return this.storage.listMetadata();
  }

  public async loadReplay(replayId: string): Promise<ReplayRecording | null> {
    return this.storage.loadReplay(replayId);
  }

  public async deleteReplay(replayId: string): Promise<boolean> {
    return this.storage.deleteReplay(replayId);
  }

  public async setFavourite(replayId: string, favourite: boolean): Promise<ReplayMetadata | null> {
    return this.storage.setFavourite(replayId, favourite);
  }
}
