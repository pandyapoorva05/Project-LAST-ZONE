import { ReplayEvent, ReplayHighlight } from './replayTypes';

/**
 * Pure deterministic highlight extractor for completed match replays.
 * Identifies highlights strictly from recorded gameplay events (never fabricated).
 */

const LONG_RANGE_THRESHOLD_METERS = 45;

export function extractReplayHighlights(params: {
  events: ReplayEvent[];
  durationSec: number;
  victory: boolean;
  playerCallsign: string;
}): ReplayHighlight[] {
  const { events, durationSec, victory, playerCallsign } = params;
  const highlights: ReplayHighlight[] = [];
  const leadIn = (t: number, sec = 2.5) => Math.max(0, Number((t - sec).toFixed(2)));

  let highestDamageEvt: ReplayEvent | null = null;
  let lastPlayerCombatEvt: ReplayEvent | null = null;
  let playerElimEvt: ReplayEvent | null = null;

  for (const ev of events) {
    if (ev.type === 'elimination') {
      const isPlayerKiller =
        ev.actorId === 'player' || ev.actorName === playerCallsign;
      const isPlayerVictim =
        ev.targetId === 'player' || ev.targetName === playerCallsign;

      if (isPlayerVictim) {
        playerElimEvt = ev;
        continue;
      }

      if (isPlayerKiller) {
        lastPlayerCombatEvt = ev;
        const isHeadshot = Boolean(ev.headshot);
        const dist = ev.distanceMeters ?? 0;

        if (isHeadshot) {
          highlights.push({
            id: `hl_hs_${ev.id}`,
            kind: 'headshot_elimination',
            title: `Headshot Elimination`,
            detail: `${ev.targetName ?? 'Hostile'}${dist > 0 ? ` · ${Math.round(dist)}m` : ''}`,
            t: ev.t,
            jumpToSec: leadIn(ev.t, 2.8),
            priority: 90,
          });
        } else {
          highlights.push({
            id: `hl_el_${ev.id}`,
            kind: 'elimination',
            title: `Elimination`,
            detail: `${ev.targetName ?? 'Hostile'}${ev.weaponId ? ` · ${ev.weaponId}` : ''}`,
            t: ev.t,
            jumpToSec: leadIn(ev.t, 2.5),
            priority: 75,
          });
        }

        if (dist >= LONG_RANGE_THRESHOLD_METERS) {
          highlights.push({
            id: `hl_lr_${ev.id}`,
            kind: 'long_range_elimination',
            title: `Long-Range Elimination`,
            detail: `${ev.targetName ?? 'Hostile'} at ${Math.round(dist)}m`,
            t: ev.t,
            jumpToSec: leadIn(ev.t, 3.0),
            priority: 85,
          });
        }
      }
    }

    if (ev.type === 'damage' && ev.isPlayerInvolved && ev.actorId === 'player') {
      lastPlayerCombatEvt = ev;
      if ((ev.damage ?? 0) > (highestDamageEvt?.damage ?? 0)) {
        highestDamageEvt = ev;
      }
    }
  }

  // Highest single-damage encounter
  if (highestDamageEvt && (highestDamageEvt.damage ?? 0) >= 20) {
    highlights.push({
      id: `hl_hd_${highestDamageEvt.id}`,
      kind: 'highest_damage',
      title: 'Highest-Damage Shot',
      detail: `${Math.round(highestDamageEvt.damage ?? 0)} dmg${highestDamageEvt.headshot ? ' (Headshot)' : ''}`,
      t: highestDamageEvt.t,
      jumpToSec: leadIn(highestDamageEvt.t, 2.4),
      priority: 70,
    });
  }

  // Final fight marker if occurring near match end
  if (lastPlayerCombatEvt && durationSec > 6 && lastPlayerCombatEvt.t >= durationSec - 25) {
    highlights.push({
      id: `hl_ff_${lastPlayerCombatEvt.id}`,
      kind: 'final_fight',
      title: 'Final Fight',
      detail: lastPlayerCombatEvt.label,
      t: lastPlayerCombatEvt.t,
      jumpToSec: leadIn(lastPlayerCombatEvt.t, 3.5),
      priority: 88,
    });
  }

  if (victory) {
    highlights.push({
      id: 'hl_victory',
      kind: 'victory',
      title: 'Match Victory',
      detail: 'Last operative standing on IRON ISLE',
      t: durationSec,
      jumpToSec: leadIn(durationSec, 4.0),
      priority: 100,
    });
  } else if (playerElimEvt || durationSec >= 0) {
    const tEnd = playerElimEvt ? playerElimEvt.t : durationSec;
    highlights.push({
      id: 'hl_eliminated',
      kind: 'player_eliminated',
      title: 'Player Eliminated',
      detail: playerElimEvt?.actorName ? `Eliminated by ${playerElimEvt.actorName}` : 'Match ended',
      t: tEnd,
      jumpToSec: leadIn(tEnd, 3.0),
      priority: 65,
    });
  }

  // Deduplicate exact same second + kind and sort chronologically
  const seen = new Set<string>();
  return highlights
    .filter((h) => {
      const key = `${h.kind}_${Math.round(h.t)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.t - b.t || b.priority - a.priority);
}

/**
 * Returns timeline markers suitable for rendering on the Replay scrubber bar.
 * Strictly event-derived (zero synthetic filler markers).
 */
export function getTimelineMarkers(events: ReplayEvent[]): ReplayEvent[] {
  const importantTypes = new Set<ReplayEvent['type']>([
    'match_start',
    'landing',
    'elimination',
    'damage',
    'healing',
    'rare_loot',
    'zone_shift',
    'match_end',
  ]);
  const markers: ReplayEvent[] = [];
  let lastDamageMarkerT = -10;

  for (const ev of events) {
    if (!importantTypes.has(ev.type)) continue;
    // Throttle dense damage tick markers to 1 every 2.5s for readability
    if (ev.type === 'damage') {
      if (!ev.isPlayerInvolved || ev.t - lastDamageMarkerT < 2.5) continue;
      lastDamageMarkerT = ev.t;
    }
    markers.push(ev);
  }
  return markers;
}
