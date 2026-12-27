import React, { useMemo, useState } from 'react';
import {
  Backpack,
  Bandage,
  Box,
  Crosshair,
  HardHat,
  Heart,
  HeartPulse,
  Radar,
  RefreshCw,
  Shield,
  Syringe,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AMMO_LABELS, WEAPONS } from '../data/catalog';
import {
  EQUIPMENT_ITEMS,
  EquipmentItemId,
  RARITY_META,
  STACK_ITEMS,
  StackItemId,
  WEAPON_RARITY,
} from '../game/lootSystem';
import { audioEngine } from '../game/audio';
import { useGameStore } from '../store/gameStore';
import { AmmoType } from '../types/game';

type Selection =
  | { kind: 'stack'; id: StackItemId }
  | { kind: 'weapon'; slot: 0 | 1 | 2 }
  | { kind: 'equipment'; slot: 'vest' | 'helmet' | 'backpack'; id: EquipmentItemId }
  | { kind: 'ammo'; ammoType: AmmoType };

const ALL_STACK_IDS: StackItemId[] = [
  'medkit',
  'bandage',
  'nano_injector',
  'armor_plate',
  'stamina_ration',
  'recon_beacon',
];

const ALL_AMMO_TYPES: AmmoType[] = ['5.56mm', '9mm', '7.62mm', '12ga', '.45acp'];

function renderStackIcon(id: StackItemId, size = 18) {
  switch (id) {
    case 'medkit':
      return <HeartPulse size={size} color="#6ea87d" />;
    case 'bandage':
      return <Bandage size={size} color="#c4bfb0" />;
    case 'nano_injector':
      return <Syringe size={size} color="#58c2c9" />;
    case 'armor_plate':
      return <Shield size={size} color="#6ca0cc" />;
    case 'stamina_ration':
      return <Zap size={size} color="#d9a959" />;
    case 'recon_beacon':
      return <Radar size={size} color="#6ca0cc" />;
  }
}

function lockCanvasPointer() {
  const canvas = document.querySelector('canvas');
  if (canvas && document.pointerLockElement !== canvas) {
    try {
      const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Fallback drag camera remains available
    }
  }
}

export const InventoryPanel: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const setMode = useGameStore((s) => s.setMode);
  const hud = useGameStore((s) => s.hud);
  const combat = useGameStore((s) => s.combat);
  const inv = useGameStore((s) => s.inventory);
  const requestSlotSwitch = useGameStore((s) => s.requestSlotSwitch);
  const enqueue = useGameStore((s) => s.enqueueInventoryAction);

  const [filter, setFilter] = useState<'all' | 'medical' | 'utility'>('all');
  const [selected, setSelected] = useState<Selection>({ kind: 'stack', id: 'medkit' });

  const visibleStackIds = useMemo(() => {
    return ALL_STACK_IDS.filter((id) => {
      if ((inv.items[id] ?? 0) <= 0) return false;
      if (filter === 'all') return true;
      return STACK_ITEMS[id].category === filter;
    });
  }, [inv.items, filter]);

  if (mode !== 'inventory') return null;

  const closeInventory = () => {
    audioEngine.playUiClick();
    setMode('playing');
    lockCanvasPointer();
  };

  const capPct = Math.min(100, (inv.used / Math.max(1, inv.capacity)) * 100);
  const hpPct = Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100);
  const armPct = Math.min(100, (hud.armor / Math.max(1, inv.maxArmor)) * 100);

  // Build selected item inspector payload
  const renderInspector = () => {
    if (selected.kind === 'stack') {
      const def = STACK_ITEMS[selected.id];
      const count = inv.items[selected.id] ?? 0;
      const rMeta = RARITY_META[def.rarity];
      const isUsingThis = inv.activeUse?.itemId === selected.id;
      return (
        <div className="inv-inspector">
          <div className="inv-insp-head" style={{ borderColor: rMeta.color }}>
            <div className="inv-insp-icon" style={{ background: rMeta.bg }}>
              {renderStackIcon(selected.id, 28)}
            </div>
            <div>
              <span className="inv-rarity-pill font-mono" style={{ color: rMeta.color, background: rMeta.bg }}>
                {rMeta.label} · {def.category.toUpperCase()}
              </span>
              <h3 className="inv-insp-title font-display">{def.name}</h3>
            </div>
          </div>
          <p className="inv-insp-desc">{def.description}</p>
          <div className="inv-stat-grid font-mono">
            <div><span className="hud-dim">OWNED</span><strong>×{count}</strong></div>
            <div><span className="hud-dim">WEIGHT</span><strong>{def.weight} / EA</strong></div>
            <div><span className="hud-dim">USE TIME</span><strong>{def.castTime.toFixed(1)}s</strong></div>
            <div><span className="hud-dim">HOTKEY</span><strong>[{def.hotkey}]</strong></div>
          </div>
          <div className="inv-insp-actions">
            <button
              type="button"
              className="btn-deploy tactical-clip-sm inv-act-btn"
              disabled={count <= 0 || Boolean(inv.activeUse)}
              onClick={() => enqueue({ type: 'use_item', itemId: selected.id })}
            >
              {isUsingThis
                ? `USING (${inv.activeUse!.timeLeft.toFixed(1)}s)`
                : def.category === 'medical'
                  ? 'USE / HEAL'
                  : 'USE ITEM'}
            </button>
            <div className="inv-drop-row">
              <button
                type="button"
                className="btn-tactical tactical-clip-sm inv-drop-btn"
                disabled={count <= 0}
                onClick={() => enqueue({ type: 'drop_item', itemId: selected.id, count: 1 })}
              >
                <Trash2 size={13} /> DROP 1
              </button>
              <button
                type="button"
                className="btn-tactical tactical-clip-sm inv-drop-btn"
                disabled={count <= 1}
                onClick={() => enqueue({ type: 'drop_item', itemId: selected.id, count })}
              >
                DROP ALL
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (selected.kind === 'weapon') {
      const slotObj = combat.slots[selected.slot];
      if (!slotObj) {
        return <div className="inv-empty-insp font-mono">Empty weapon slot.</div>;
      }
      const w = WEAPONS[slotObj.weaponId];
      const rar = WEAPON_RARITY[slotObj.weaponId];
      const rMeta = RARITY_META[rar];
      const res = combat.reserveAmmo[w.ammoType];
      return (
        <div className="inv-inspector">
          <div className="inv-insp-head" style={{ borderColor: rMeta.color }}>
            <div className="inv-insp-icon" style={{ background: rMeta.bg }}>
              <Crosshair size={26} color={rMeta.color} />
            </div>
            <div>
              <span className="inv-rarity-pill font-mono" style={{ color: rMeta.color, background: rMeta.bg }}>
                {rMeta.label} · {w.code}
              </span>
              <h3 className="inv-insp-title font-display">{w.name}</h3>
            </div>
          </div>
          <p className="inv-insp-desc">{w.description}</p>
          <div className="inv-stat-grid font-mono">
            <div><span className="hud-dim">DAMAGE</span><strong>{w.damage}{w.pellets > 1 ? ` ×${w.pellets}` : ''}</strong></div>
            <div><span className="hud-dim">MAG</span><strong>{slotObj.ammoInMag} / {w.magSize}</strong></div>
            <div><span className="hud-dim">RESERVE</span><strong>{res}</strong></div>
            <div><span className="hud-dim">RELOAD</span><strong>{w.reloadTime}s</strong></div>
          </div>
          <div className="inv-insp-actions">
            <button
              type="button"
              className="btn-deploy tactical-clip-sm inv-act-btn"
              disabled={combat.activeSlot === selected.slot}
              onClick={() => {
                requestSlotSwitch(selected.slot);
                audioEngine.playUiClick();
              }}
            >
              {combat.activeSlot === selected.slot ? 'EQUIPPED' : `EQUIP SLOT ${selected.slot + 1}`}
            </button>
            <button
              type="button"
              className="btn-tactical tactical-clip-sm inv-drop-btn"
              onClick={() => enqueue({ type: 'drop_weapon', slot: selected.slot })}
            >
              <Trash2 size={13} /> DROP WEAPON
            </button>
          </div>
        </div>
      );
    }

    if (selected.kind === 'equipment') {
      const eq = EQUIPMENT_ITEMS[selected.id];
      const rMeta = RARITY_META[eq.rarity];
      return (
        <div className="inv-inspector">
          <div className="inv-insp-head" style={{ borderColor: rMeta.color }}>
            <div className="inv-insp-icon" style={{ background: rMeta.bg }}>
              {selected.slot === 'helmet' ? (
                <HardHat size={26} color={rMeta.color} />
              ) : selected.slot === 'backpack' ? (
                <Backpack size={26} color={rMeta.color} />
              ) : (
                <Shield size={26} color={rMeta.color} />
              )}
            </div>
            <div>
              <span className="inv-rarity-pill font-mono" style={{ color: rMeta.color, background: rMeta.bg }}>
                {rMeta.label} · {eq.slot.toUpperCase()}
              </span>
              <h3 className="inv-insp-title font-display">{eq.name}</h3>
            </div>
          </div>
          <p className="inv-insp-desc">{eq.description}</p>
          <div className="inv-stat-grid font-mono">
            <div><span className="hud-dim">TIER</span><strong>LV.{eq.level}</strong></div>
            <div>
              <span className="hud-dim">BONUS</span>
              <strong>
                {eq.maxArmor
                  ? `${eq.maxArmor} ARM`
                  : eq.headReduction
                    ? `-${Math.round(eq.headReduction * 100)}%`
                    : `+${eq.capacityBonus} SLOTS`}
              </strong>
            </div>
          </div>
          <div className="inv-insp-actions">
            <button
              type="button"
              className="btn-tactical tactical-clip-sm inv-drop-btn"
              onClick={() => enqueue({ type: 'drop_equipment', slot: selected.slot })}
            >
              <Trash2 size={13} /> DROP {eq.slot.toUpperCase()}
            </button>
          </div>
        </div>
      );
    }

    // Ammo inspector
    const have = combat.reserveAmmo[selected.ammoType] ?? 0;
    return (
      <div className="inv-inspector">
        <div className="inv-insp-head" style={{ borderColor: '#8ea367' }}>
          <div className="inv-insp-icon" style={{ background: 'rgba(138,153,102,0.18)' }}>
            <Box size={26} color="#8ea367" />
          </div>
          <div>
            <span className="inv-rarity-pill font-mono" style={{ color: '#8ea367', background: 'rgba(138,153,102,0.18)' }}>
              AMMUNITION
            </span>
            <h3 className="inv-insp-title font-display">{AMMO_LABELS[selected.ammoType]}</h3>
          </div>
        </div>
        <p className="inv-insp-desc">Reserve tactical munitions stored inside your harness pouches. Automatically drawn when reloading matching firearms.</p>
        <div className="inv-stat-grid font-mono">
          <div><span className="hud-dim">RESERVE</span><strong>{have}</strong></div>
          <div><span className="hud-dim">STORAGE</span><strong>POUCH</strong></div>
        </div>
        <div className="inv-insp-actions">
          <div className="inv-drop-row">
            <button
              type="button"
              className="btn-tactical tactical-clip-sm inv-drop-btn"
              disabled={have <= 0}
              onClick={() => enqueue({ type: 'drop_ammo', ammoType: selected.ammoType, amount: Math.min(20, have) })}
            >
              <Trash2 size={13} /> DROP 20
            </button>
            <button
              type="button"
              className="btn-tactical tactical-clip-sm inv-drop-btn"
              disabled={have <= 0}
              onClick={() => enqueue({ type: 'drop_ammo', ammoType: selected.ammoType, amount: have })}
            >
              DROP ALL
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="inv-overlay">
      <div className="inv-window tactical-panel tactical-clip">
        {/* Header */}
        <div className="inv-header">
          <div>
            <div className="overlay-kicker" style={{ marginBottom: 3 }}>
              <Backpack size={12} /> FIELD LOADOUT &amp; INVENTORY // SEED #{inv.lootSeed}
            </div>
            <h2 className="inv-title font-display">TACTICAL INVENTORY</h2>
          </div>

          <div className="inv-header-vitals font-mono">
            <div className="inv-vital-pill">
              <Heart size={13} color="#8a9966" />
              <div className="inv-mini-track">
                <div className="inv-mini-fill" style={{ width: `${hpPct}%`, background: '#8a9966' }} />
              </div>
              <span>{hud.health}</span>
            </div>
            <div className="inv-vital-pill">
              <Shield size={13} color="#6ca0cc" />
              <div className="inv-mini-track">
                <div className="inv-mini-fill" style={{ width: `${armPct}%`, background: '#5b8ea8' }} />
              </div>
              <span>{hud.armor}/{inv.maxArmor}</span>
            </div>
            <button
              type="button"
              className="btn-tactical tactical-clip-sm inv-reroll-btn"
              title="Randomize world loot spawn seed"
              onClick={() => enqueue({ type: 'reroll_loot' })}
            >
              <RefreshCw size={13} /> RESEED LOOT
            </button>
            <button type="button" className="btn-deploy tactical-clip-sm inv-close-btn" onClick={closeInventory}>
              <X size={15} /> CLOSE [TAB]
            </button>
          </div>
        </div>

        {/* Active Healing Bar inside Inventory */}
        {inv.activeUse && (
          <div className="inv-cast-banner font-mono">
            <div className="inv-cast-top">
              <span>USING {inv.activeUse.label.toUpperCase()}...</span>
              <span>{inv.activeUse.timeLeft.toFixed(1)}s</span>
              <button
                type="button"
                className="inv-cancel-link"
                onClick={() => enqueue({ type: 'cancel_use' })}
              >
                CANCEL
              </button>
            </div>
            <div className="reload-bar-track">
              <div
                className="reload-bar-fill"
                style={{ width: `${Math.round(inv.activeUse.progress * 100)}%`, background: '#6ea87d' }}
              />
            </div>
          </div>
        )}

        {/* 3-Column Body */}
        <div className="inv-body">
          {/* LEFT: Weapons + Equipment + Ammo Storage */}
          <div className="inv-col">
            <div className="inv-sec-label font-mono">WEAPON SLOTS</div>
            <div className="inv-slot-list">
              {([0, 1, 2] as const).map((slotIdx) => {
                const sObj = combat.slots[slotIdx];
                const def = sObj ? WEAPONS[sObj.weaponId] : null;
                const rar = sObj ? RARITY_META[WEAPON_RARITY[sObj.weaponId]] : null;
                const isSel = selected.kind === 'weapon' && selected.slot === slotIdx;
                return (
                  <button
                    key={slotIdx}
                    type="button"
                    className={`inv-gear-card ${isSel ? 'selected' : ''} ${combat.activeSlot === slotIdx ? 'equipped' : ''}`}
                    style={{ borderLeftColor: rar ? rar.color : undefined }}
                    onClick={() => def && setSelected({ kind: 'weapon', slot: slotIdx })}
                  >
                    <span className="inv-slot-key font-mono">{slotIdx + 1}</span>
                    <div className="inv-gear-meta">
                      <span className="inv-gear-name font-display">{def ? def.name : 'EMPTY SLOT'}</span>
                      <span className="inv-gear-sub font-mono">
                        {def && sObj
                          ? `${def.code} · ${sObj.ammoInMag}/${def.magSize} (+${combat.reserveAmmo[def.ammoType]})`
                          : 'Pick up weapon [E]'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>PROTECTIVE EQUIPMENT</div>
            <div className="inv-slot-list">
              {(['helmet', 'vest', 'backpack'] as const).map((eqSlot) => {
                const eqId = inv.equipment[eqSlot];
                const eq = eqId ? EQUIPMENT_ITEMS[eqId] : null;
                const rar = eq ? RARITY_META[eq.rarity] : null;
                const isSel = selected.kind === 'equipment' && selected.slot === eqSlot;
                return (
                  <button
                    key={eqSlot}
                    type="button"
                    className={`inv-gear-card ${isSel ? 'selected' : ''}`}
                    style={{ borderLeftColor: rar ? rar.color : undefined }}
                    onClick={() => eqId && setSelected({ kind: 'equipment', slot: eqSlot, id: eqId })}
                  >
                    {eqSlot === 'helmet' ? (
                      <HardHat size={15} color={rar?.color ?? '#6e756e'} />
                    ) : eqSlot === 'backpack' ? (
                      <Backpack size={15} color={rar?.color ?? '#6e756e'} />
                    ) : (
                      <Shield size={15} color={rar?.color ?? '#6e756e'} />
                    )}
                    <div className="inv-gear-meta">
                      <span className="inv-gear-name font-display">
                        {eq ? eq.name : `NO ${eqSlot.toUpperCase()}`}
                      </span>
                      <span className="inv-gear-sub font-mono">
                        {eq
                          ? eq.maxArmor
                            ? `MAX ARMOR ${eq.maxArmor}`
                            : eq.headReduction
                              ? `HEAD DMG -${Math.round(eq.headReduction * 100)}%`
                              : `CAPACITY +${eq.capacityBonus}`
                          : eqSlot.toUpperCase()}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>AMMUNITION STORAGE</div>
            <div className="inv-ammo-grid font-mono">
              {ALL_AMMO_TYPES.map((aType) => {
                const amt = combat.reserveAmmo[aType] ?? 0;
                const isSel = selected.kind === 'ammo' && selected.ammoType === aType;
                return (
                  <button
                    key={aType}
                    type="button"
                    className={`inv-ammo-chip ${isSel ? 'selected' : ''} ${amt === 0 ? 'empty' : ''}`}
                    onClick={() => setSelected({ kind: 'ammo', ammoType: aType })}
                  >
                    <span>{AMMO_LABELS[aType].split(' ')[0]}</span>
                    <strong>{amt}</strong>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CENTER: Backpack Capacity + Medical/Utility Grid */}
          <div className="inv-col inv-col-center">
            <div className="inv-cap-row font-mono">
              <span className="inv-sec-label">BACKPACK STORAGE</span>
              <span className={inv.used >= inv.capacity ? 'inv-cap-full' : 'hud-accent'}>
                {inv.used} / {inv.capacity} SLOTS
              </span>
            </div>
            <div className="inv-cap-track">
              <div
                className="inv-cap-fill"
                style={{
                  width: `${capPct}%`,
                  background: capPct > 90 ? '#d94141' : capPct > 70 ? '#d9a959' : '#8a9966',
                }}
              />
            </div>

            <div className="inv-filter-row font-mono">
              {(['all', 'medical', 'utility'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`seg-btn ${filter === f ? 'active' : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="inv-bag-grid">
              {visibleStackIds.map((id) => {
                const def = STACK_ITEMS[id];
                const count = inv.items[id];
                const rar = RARITY_META[def.rarity];
                const isSel = selected.kind === 'stack' && selected.id === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`inv-item-card ${isSel ? 'selected' : ''}`}
                    style={{ borderTopColor: rar.color }}
                    onClick={() => setSelected({ kind: 'stack', id })}
                  >
                    <div className="inv-item-top font-mono">
                      <span className="inv-item-key">[{def.hotkey}]</span>
                      <span className="inv-item-qty">×{count}</span>
                    </div>
                    <div className="inv-item-icon">{renderStackIcon(id, 24)}</div>
                    <div className="inv-item-name font-display">{def.shortName}</div>
                    <div className="inv-item-wt font-mono">WT {def.weight * count}</div>
                  </button>
                );
              })}
              {visibleStackIds.length === 0 && (
                <div className="inv-empty-bag font-mono">
                  No {filter === 'all' ? '' : `${filter} `}items in backpack.
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Item Inspector */}
          <div className="inv-col">{renderInspector()}</div>
        </div>
      </div>
    </div>
  );
};
