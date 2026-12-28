import {
  ClientInputFrame,
  MatchAllocation,
  MatchmakingTicket,
  PlayerSession,
  ServerToClientMessage,
} from './protocol';

/**
 * Clean transport boundary isolating gameplay UI/controller from networking layer.
 *
 * Current implementation (`LocalSinglePlayerTransport`) runs 100% locally in the browser
 * with NO remote server connection. Online multiplayer is prepared architecturally only.
 */
export interface IMatchTransport {
  readonly isOnline: boolean;
  connect(session: PlayerSession): Promise<void>;
  disconnect(): void;
  enqueueMatchmaking(region: string, mode: 'battle_royale' | 'training'): Promise<MatchmakingTicket>;
  cancelMatchmaking(ticketId: string): Promise<void>;
  sendInput(frame: ClientInputFrame): void;
  onMessage(handler: (msg: ServerToClientMessage) => void): () => void;
}

export class LocalSinglePlayerTransport implements IMatchTransport {
  public readonly isOnline = false;
  private listeners = new Set<(msg: ServerToClientMessage) => void>();

  public async connect(_session: PlayerSession): Promise<void> {
    this.emit({
      type: 'welcome',
      serverTimeMs: Date.now(),
      tickRateHz: 60,
    });
  }

  public disconnect(): void {
    this.listeners.clear();
  }

  public async enqueueMatchmaking(
    region: string,
    mode: 'battle_royale' | 'training',
  ): Promise<MatchmakingTicket> {
    const ticket: MatchmakingTicket = {
      ticketId: `local_${Date.now()}`,
      sessionId: 'local_player',
      mode,
      region,
      mmr: 0,
      queuedAtMs: Date.now(),
    };
    const allocation: MatchAllocation = {
      matchId: `local_match_${Date.now()}`,
      serverEndpoint: 'local://in-browser',
      region,
      mode,
      seed: Math.floor(Math.random() * 1_000_000_000),
      maxPlayers: 16,
      fillWithBots: mode === 'battle_royale',
      botDifficulty: 'operator',
    };
    this.emit({ type: 'match_found', allocation });
    return ticket;
  }

  public async cancelMatchmaking(_ticketId: string): Promise<void> {
    // Local mode cancels instantaneously
  }

  public sendInput(_frame: ClientInputFrame): void {
    // In single-player mode, PlayerController directly drives local physics
  }

  public onMessage(handler: (msg: ServerToClientMessage) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  private emit(msg: ServerToClientMessage) {
    this.listeners.forEach((fn) => fn(msg));
  }
}
