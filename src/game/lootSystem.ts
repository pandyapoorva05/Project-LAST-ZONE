import { AMMO_LABELS, WEAPONS } from '../data/catalog';
import {
  COMPOUNDS,
  createRng,
  getTerrainHeight,
  getWalkableHeight,
} from '../data/islandLayout';
import { AmmoType, WeaponId } from '../types/game';

export type LootCategory = 'weapon' | 'ammo' | 'medical' | 'equipment' | 'utility';
export type ItemRarity = 'standard' | 'tactical' | 'elite' | 'veteran';

export type MedicalItemId = 'medkit' | 'bandage' | 'nano_injector';
export type UtilityItemId = 'armor_plate' | 'stamina_ration' | 'recon_beacon';
export type EquipmentItemId =
  | 'vest_lv1'
  | 'vest_lv2'
  | 'vest_lv3'
  | 'helmet_lv1'
  | 'helmet_lv2'
  | 'helmet_lv3'
  | 'backpack_lv1'
  | 'backpack_lv2'
  | 'backpack_lv3';

export type StackItemId = MedicalItemId | UtilityItemId;

export interface RarityMeta {
  id: ItemRarity;
  label: string;
  color: string;
  bg: string;
}

export const RARITY_META: Record<ItemRarity, RarityMeta> = {
  standard: {
    id: 'standard',
    label: 'STANDARD',
    color: '#9aa4a8',
    bg: 'rgba(140, 150, 153, 0.16)',
  },
  tactical: {
    id: 'tactical',
    label: 'TACTICAL',
    color: '#8ea367',
    bg: 'rgba(138, 153, 102, 0.18)',
  },
  elite: {
    id: 'elite',
    label: 'ELITE',
    color: '#6ca0cc',
    bg: 'rgba(108, 160, 204, 0.18)',
  },
  veteran: {
    id: 'veteran',
    label: 'PROTOTYPE',
    color: '#d9a959',
    bg: 'rgba(217, 169, 89, 0.2)',
  },
};

export interface StackItemDef {
  id: StackItemId;
  category: 'medical' | 'utility';
  name: string;
  shortName: string;
  rarity: ItemRarity;
  weight: number;
  maxStack: number;
  castTime: number; // seconds
  healAmount?: number;
  staminaAmount?: number;
  armorRestore?: number;
  description: string;
  hotkey?: string;
}

export const STACK_ITEMS: Record<StackItemId, StackItemDef> = {
  medkit: {
    id: 'medkit',
    category: 'medical',
    name: 'Field Medkit',
    shortName: 'MEDKIT',
    rarity: 'tactical',
    weight: 2,
    maxStack: 4,
    castTime: 4.0,
    healAmount: 60,
    description: 'Sealed trauma kit containing bio-gel dressings and coagulant patches. Restores 60 integrity over 4.0s.',
    hotkey: '4',
  },
  bandage: {
    id: 'bandage',
    category: 'medical',
    name: 'Trauma Patch',
    shortName: 'PATCH',
    rarity: 'standard',
    weight: 1,
    maxStack: 8,
    castTime: 2.2,
    healAmount: 25,
    description: 'Fast-acting compression dressing for rapid field stabilization. Restores 25 integrity over 2.2s.',
    hotkey: '5',
  },
  nano_injector: {
    id: 'nano_injector',
    category: 'medical',
    name: 'Nano-Injector',
    shortName: 'INJECTOR',
    rarity: 'elite',
    weight: 1,
    maxStack: 4,
    castTime: 1.8,
    healAmount: 35,
    staminaAmount: 100,
    description: 'Auto-injector loaded with restorative nanites and stimulant buffer. Restores 35 integrity and full stamina.',
    hotkey: '6',
  },
  armor_plate: {
    id: 'armor_plate',
    category: 'utility',
    name: 'Armor Plate',
    shortName: 'PLATE',
    rarity: 'tactical',
    weight: 2,
    maxStack: 5,
    castTime: 2.6,
    armorRestore: 40,
    description: 'Ceramic-composite replacement insert for tactical vests. Restores 40 armor points up to vest capacity.',
    hotkey: '7',
  },
  stamina_ration: {
    id: 'stamina_ration',
    category: 'utility',
    name: 'Stamina Ration',
    shortName: 'RATION',
    rarity: 'standard',
    weight: 1,
    maxStack: 6,
    castTime: 1.4,
    staminaAmount: 100,
    description: 'Compact electrolyte field pack. Fully refills stamina and halves sprint drain for 10 seconds.',
    hotkey: '8',
  },
  recon_beacon: {
    id: 'recon_beacon',
    category: 'utility',
    name: 'Recon Beacon',
    shortName: 'BEACON',
    rarity: 'elite',
    weight: 1,
    maxStack: 3,
    castTime: 1.5,
    description: 'Short-range acoustic pulse unit. Reveals all nearby hostile automatons on your mini-map for 15 seconds.',
    hotkey: '9',
  },
};

export interface EquipmentDef {
  id: EquipmentItemId;
  slot: 'vest' | 'helmet' | 'backpack';
  level: 1 | 2 | 3;
  name: string;
  rarity: ItemRarity;
  maxArmor?: number;
  headReduction?: number; // 0..1 mitigation
  capacityBonus?: number;
  description: string;
}

export const EQUIPMENT_ITEMS: Record<EquipmentItemId, EquipmentDef> = {
  vest_lv1: {
    id: 'vest_lv1',
    slot: 'vest',
    level: 1,
    name: 'Scout Vest Lv.1',
    rarity: 'standard',
    maxArmor: 40,
    description: 'Light woven ballistic carrier supporting up to 40 armor points.',
  },
  vest_lv2: {
    id: 'vest_lv2',
    slot: 'vest',
    level: 2,
    name: 'Tactical Vest Lv.2',
    rarity: 'tactical',
    maxArmor: 70,
    description: 'Reinforced plate carrier rated for mid-range firefights (70 max armor).',
  },
  vest_lv3: {
    id: 'vest_lv3',
    slot: 'vest',
    level: 3,
    name: 'Aegis Rig Lv.3',
    rarity: 'veteran',
    maxArmor: 100,
    description: 'Heavy prototype ceramic-alloy harness offering full 100 armor capacity.',
  },
  helmet_lv1: {
    id: 'helmet_lv1',
    slot: 'helmet',
    level: 1,
    name: 'Field Helmet Lv.1',
    rarity: 'standard',
    headReduction: 0.18,
    description: 'Standard composite shell reducing incoming head trauma by 18%.',
  },
  helmet_lv2: {
    id: 'helmet_lv2',
    slot: 'helmet',
    level: 2,
    name: 'Ops Helmet Lv.2',
    rarity: 'tactical',
    headReduction: 0.32,
    description: 'High-cut tactical helmet with side rails (-32% head damage).',
  },
  helmet_lv3: {
    id: 'helmet_lv3',
    slot: 'helmet',
    level: 3,
    name: 'Iron Visor Lv.3',
    rarity: 'veteran',
    headReduction: 0.48,
    description: 'Full-spectrum ballistic visor helmet reducing head trauma by 48%.',
  },
  backpack_lv1: {
    id: 'backpack_lv1',
    slot: 'backpack',
    level: 1,
    name: 'Patrol Pack Lv.1',
    rarity: 'standard',
    capacityBonus: 6,
    description: 'Compact canvas field pack adding +6 backpack storage slots.',
  },
  backpack_lv2: {
    id: 'backpack_lv2',
    slot: 'backpack',
    level: 2,
    name: 'Assault Pack Lv.2',
    rarity: 'tactical',
    capacityBonus: 12,
    description: 'Modular tactical ruck adding +12 backpack storage slots.',
  },
  backpack_lv3: {
    id: 'backpack_lv3',
    slot: 'backpack',
    level: 3,
    name: 'Expedition Pack Lv.3',
    rarity: 'elite',
    capacityBonus: 18,
    description: 'High-volume military frame pack adding +18 backpack storage slots.',
  },
};

export const WEAPON_RARITY: Record<WeaponId, ItemRarity> = {
  p45_pistol: 'standard',
  mk9_smg: 'tactical',
  s12_shotgun: 'tactical',
  k14_ar: 'elite',
  m24_dmr: 'veteran',
};

export const BASE_BACKPACK_CAPACITY = 16;

export interface WorldLootItem {
  uid: string;
  category: LootCategory;
  rarity: ItemRarity;
  position: [number, number, number];
  compound: string;
  collected: boolean;
  // Payload fields (exact one category active)
  weaponId?: WeaponId;
  ammoInMag?: number;
  ammoType?: AmmoType;
  amount?: number;
  stackItemId?: StackItemId;
  equipmentId?: EquipmentItemId;
}

export interface EquippedGearState {
  vest: EquipmentItemId | null;
  helmet: EquipmentItemId | null;
  backpack: EquipmentItemId | null;
}

export function getBackpackCapacity(gear: EquippedGearState): number {
  const bonus = gear.backpack ? (EQUIPMENT_ITEMS[gear.backpack].capacityBonus ?? 0) : 0;
  return BASE_BACKPACK_CAPACITY + bonus;
}

export function getMaxArmor(gear: EquippedGearState): number {
  return gear.vest ? (EQUIPMENT_ITEMS[gear.vest].maxArmor ?? 40) : 25;
}

export function getBackpackUsed(items: Record<StackItemId, number>): number {
  let total = 0;
  (Object.keys(items) as StackItemId[]).forEach((id) => {
    total += (items[id] ?? 0) * STACK_ITEMS[id].weight;
  });
  return total;
}

export function getLootDisplayInfo(item: WorldLootItem): { name: string; sublabel: string; catLabel: string } {
  if (item.category === 'weapon' && item.weaponId) {
    const w = WEAPONS[item.weaponId];
    return {
      name: w.name,
      sublabel: `${w.code} · MAG ${item.ammoInMag ?? w.magSize}/${w.magSize} · DMG ${w.damage}`,
      catLabel: 'WEAPON',
    };
  }
  if (item.category === 'ammo' && item.ammoType) {
    return {
      name: `${AMMO_LABELS[item.ammoType]} ×${item.amount ?? 30}`,
      sublabel: 'AMMUNITION SUPPLY',
      catLabel: 'AMMO',
    };
  }
  if ((item.category === 'medical' || item.category === 'utility') && item.stackItemId) {
    const def = STACK_ITEMS[item.stackItemId];
    const effect = def.healAmount
      ? `+${def.healAmount} HP`
      : def.armorRestore
        ? `+${def.armorRestore} ARMOR`
        : def.staminaAmount
          ? '+100 STAMINA'
          : 'RECON SCAN';
    return {
      name: `${def.name}${(item.amount ?? 1) > 1 ? ` ×${item.amount}` : ''}`,
      sublabel: `${effect} · ${def.castTime.toFixed(1)}s · WT ${def.weight}`,
      catLabel: def.category.toUpperCase(),
    };
  }
  if (item.category === 'equipment' && item.equipmentId) {
    const eq = EQUIPMENT_ITEMS[item.equipmentId];
    const stat = eq.maxArmor
      ? `${eq.maxArmor} MAX ARMOR`
      : eq.headReduction
        ? `-${Math.round(eq.headReduction * 100)}% HEAD DMG`
        : `+${eq.capacityBonus} SLOTS`;
    return {
      name: eq.name,
      sublabel: `${eq.slot.toUpperCase()} · ${stat}`,
      catLabel: 'EQUIPMENT',
    };
  }
  return { name: 'Supply Item', sublabel: 'TACTICAL GEAR', catLabel: 'LOOT' };
}

let uidCounter = 1;
export function nextLootUid(prefix = 'loot'): string {
  return `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;
}

/**
 * Generates randomized match loot inside buildings, warehouses, compounds,
 * bridges, and outdoor supply caches. Every match seed reshuffles availability & rarity!
 */
export function generateMatchLoot(seed = Math.floor(Math.random() * 1_000_000_000)): {
  seed: number;
  items: WorldLootItem[];
} {
  const rng = createRng(seed);
  const items: WorldLootItem[] = [];

  const weaponsPool: WeaponId[] = ['k14_ar', 'mk9_smg', 'm24_dmr', 's12_shotgun', 'p45_pistol'];
  const ammoPool: AmmoType[] = ['5.56mm', '9mm', '7.62mm', '12ga', '.45acp'];
  const medicalPool: StackItemId[] = ['bandage', 'bandage', 'medkit', 'nano_injector'];
  const utilityPool: StackItemId[] = ['armor_plate', 'stamina_ration', 'recon_beacon'];
  const equipPool: EquipmentItemId[] = [
    'vest_lv1',
    'vest_lv2',
    'vest_lv3',
    'helmet_lv1',
    'helmet_lv2',
    'helmet_lv3',
    'backpack_lv1',
    'backpack_lv2',
    'backpack_lv3',
  ];

  const pushLoot = (
    x: number,
    z: number,
    compound: string,
    partial: Omit<WorldLootItem, 'uid' | 'position' | 'compound' | 'collected'>,
    yOverride?: number,
  ) => {
    const y = yOverride ?? getWalkableHeight(x, z) + 0.3;
    items.push({
      uid: nextLootUid('w'),
      position: [x, y, z],
      compound,
      collected: false,
      ...partial,
    });
  };

  // Weighted rarity-aware pickers
  const pickWeapon = (): WeaponId => {
    const r = rng();
    if (r < 0.28) return 'k14_ar';
    if (r < 0.52) return 'mk9_smg';
    if (r < 0.72) return 's12_shotgun';
    if (r < 0.88) return 'm24_dmr';
    return 'p45_pistol';
  };

  const pickEquipment = (): EquipmentItemId => {
    const r = rng();
    const lv: 1 | 2 | 3 = r < 0.5 ? 1 : r < 0.83 ? 2 : 3;
    const slotRoll = rng();
    if (slotRoll < 0.38) return `vest_lv${lv}` as EquipmentItemId;
    if (slotRoll < 0.72) return `helmet_lv${lv}` as EquipmentItemId;
    return `backpack_lv${lv}` as EquipmentItemId;
  };

  const pickAmmoAmt = (a: AmmoType) =>
    a === '5.56mm' ? 42 : a === '9mm' ? 48 : a === '7.62mm' ? 16 : a === '12ga' ? 12 : 24;

  // -------- GUARANTEED STARTER CACHE right ahead of spawn (z = 27..31) --------
  // Gives immediate hands-on testing of EVERY loot category & rarity!
  pushLoot(-3.0, 30.2, 'IRON BRIDGE SOUTH', { category: 'weapon', rarity: WEAPON_RARITY.mk9_smg, weaponId: 'mk9_smg', ammoInMag: WEAPONS.mk9_smg.magSize });
  pushLoot(3.0, 30.2, 'IRON BRIDGE SOUTH', { category: 'weapon', rarity: WEAPON_RARITY.s12_shotgun, weaponId: 's12_shotgun', ammoInMag: WEAPONS.s12_shotgun.magSize });
  pushLoot(-3.2, 27.6, 'IRON BRIDGE SOUTH', { category: 'weapon', rarity: WEAPON_RARITY.m24_dmr, weaponId: 'm24_dmr', ammoInMag: WEAPONS.m24_dmr.magSize });
  pushLoot(3.2, 27.6, 'IRON BRIDGE SOUTH', { category: 'ammo', rarity: 'tactical', ammoType: '5.56mm', amount: 56 });
  pushLoot(-1.3, 28.8, 'IRON BRIDGE SOUTH', { category: 'medical', rarity: 'tactical', stackItemId: 'medkit', amount: 1 });
  pushLoot(1.3, 28.8, 'IRON BRIDGE SOUTH', { category: 'equipment', rarity: 'tactical', equipmentId: 'vest_lv2' });
  pushLoot(0.0, 26.8, 'IRON BRIDGE SOUTH', { category: 'equipment', rarity: 'elite', equipmentId: 'backpack_lv2' });
  pushLoot(4.4, 29.0, 'IRON BRIDGE SOUTH', { category: 'utility', rarity: 'elite', stackItemId: 'recon_beacon', amount: 1 });

  // -------- INTERIOR & COMPOUND SPAWN POINTS (randomized each match!) --------
  const aegis = COMPOUNDS.find((c) => c.id === 'aegis_base')!;
  const harbor = COMPOUNDS.find((c) => c.id === 'harbor_warehouses')!;
  const ash = COMPOUNDS.find((c) => c.id === 'ashwood_village')!;
  const bravo = COMPOUNDS.find((c) => c.id === 'outpost_bravo')!;
  const mill = COMPOUNDS.find((c) => c.id === 'timberline_mill')!;
  const range = COMPOUNDS.find((c) => c.id === 'training_range')!;

  const spawnPoints: Array<{ compound: string; x: number; z: number; y?: number; guaranteedHighTier?: boolean }> = [
    // Aegis Base — inside Command Bunker, Barracks, Helipad & courtyard
    { compound: 'AEGIS BASE', x: aegis.centerX - 4, z: aegis.centerZ - 13, y: aegis.flattenHeight! + 0.36, guaranteedHighTier: true },
    { compound: 'AEGIS BASE', x: aegis.centerX + 2, z: aegis.centerZ - 13, y: aegis.flattenHeight! + 0.36 },
    { compound: 'AEGIS BASE', x: aegis.centerX - 19, z: aegis.centerZ + 6, y: aegis.flattenHeight! + 0.36 },
    { compound: 'AEGIS BASE', x: aegis.centerX - 19, z: aegis.centerZ + 2, y: aegis.flattenHeight! + 0.36 },
    { compound: 'AEGIS BASE', x: aegis.centerX + 16, z: aegis.centerZ + 4, y: aegis.flattenHeight! + 0.38 },
    { compound: 'AEGIS BASE', x: aegis.centerX + 10, z: aegis.centerZ - 4, y: aegis.flattenHeight! + 0.3 },
    { compound: 'AEGIS BASE', x: aegis.centerX - 8, z: aegis.centerZ + 16, y: aegis.flattenHeight! + 0.3 },
    { compound: 'AEGIS BASE', x: aegis.centerX + 21, z: aegis.centerZ + 19, y: aegis.flattenHeight! + 6.55, guaranteedHighTier: true }, // top of Watchtower!

    // Harbor Yard — inside Warehouse A & Warehouse B + Container Yard
    { compound: 'HARBOR YARD', x: harbor.centerX - 10, z: harbor.centerZ - 12, y: harbor.flattenHeight! + 0.36 },
    { compound: 'HARBOR YARD', x: harbor.centerX - 4, z: harbor.centerZ - 12, y: harbor.flattenHeight! + 0.36, guaranteedHighTier: true },
    { compound: 'HARBOR YARD', x: harbor.centerX + 12, z: harbor.centerZ + 8, y: harbor.flattenHeight! + 0.36 },
    { compound: 'HARBOR YARD', x: harbor.centerX + 12, z: harbor.centerZ + 12, y: harbor.flattenHeight! + 0.36 },
    { compound: 'HARBOR YARD', x: harbor.centerX - 4, z: harbor.centerZ + 10, y: harbor.flattenHeight! + 0.3 },
    { compound: 'HARBOR YARD', x: harbor.centerX + 4, z: harbor.centerZ - 8, y: harbor.flattenHeight! + 0.3 },

    // Ashwood Village — inside all 4 abandoned houses + central lane
    { compound: 'ASHWOOD', x: ash.centerX - 12, z: ash.centerZ - 12, y: ash.flattenHeight! + 0.36 },
    { compound: 'ASHWOOD', x: ash.centerX + 13, z: ash.centerZ - 11, y: ash.flattenHeight! + 0.36 },
    { compound: 'ASHWOOD', x: ash.centerX - 11, z: ash.centerZ + 14, y: ash.flattenHeight! + 0.36 },
    { compound: 'ASHWOOD', x: ash.centerX + 12, z: ash.centerZ + 13, y: ash.flattenHeight! + 0.36, guaranteedHighTier: true },
    { compound: 'ASHWOOD', x: ash.centerX, z: ash.centerZ + 2, y: ash.flattenHeight! + 0.3 },

    // Outpost Bravo — inside pillbox bunker + exterior sandbags
    { compound: 'OUTPOST BRAVO', x: bravo.centerX, z: bravo.centerZ - 2, y: bravo.flattenHeight! + 0.36, guaranteedHighTier: true },
    { compound: 'OUTPOST BRAVO', x: bravo.centerX - 6, z: bravo.centerZ + 5, y: bravo.flattenHeight! + 0.3 },
    { compound: 'OUTPOST BRAVO', x: bravo.centerX + 6, z: bravo.centerZ + 6, y: bravo.flattenHeight! + 0.3 },

    // Timber Mill — inside storage cabin + sawmill shed
    { compound: 'TIMBER MILL', x: mill.centerX - 7, z: mill.centerZ - 6, y: mill.flattenHeight! + 0.36 },
    { compound: 'TIMBER MILL', x: mill.centerX + 7, z: mill.centerZ + 1, y: mill.flattenHeight! + 0.3 },
    { compound: 'TIMBER MILL', x: mill.centerX - 2, z: mill.centerZ + 8, y: mill.flattenHeight! + 0.3 },

    // Firing Range — supply bench
    { compound: 'FIRING RANGE', x: range.centerX - 4, z: range.centerZ - 9, y: range.flattenHeight! + 0.3 },
    { compound: 'FIRING RANGE', x: range.centerX + 4, z: range.centerZ - 9, y: range.flattenHeight! + 0.3 },

    // Outdoor roadside & bridge tactical caches
    { compound: 'IRON BRIDGE', x: -3.5, z: 6, y: 4.5 },
    { compound: 'IRON BRIDGE', x: 3.5, z: -12, y: 4.5 },
    { compound: 'WEST CROSSING', x: -85, z: -7 },
    { compound: 'CENTRAL ROAD', x: -6.2, z: 46 },
    { compound: 'CENTRAL ROAD', x: 6.5, z: 48 },
    { compound: 'TIMBERLINE WOODS', x: -42, z: -38 },
    { compound: 'NORTH RIDGE', x: 38, z: -40 },
    { compound: 'COASTAL FLATS', x: 46, z: 32 },
  ];

  for (const sp of spawnPoints) {
    // 18% chance outdoor/non-priority spot is empty for authentic match variation
    if (!sp.guaranteedHighTier && rng() < 0.16) continue;

    const roll = sp.guaranteedHighTier ? 0.08 + rng() * 0.72 : rng();
    if (roll < 0.28) {
      const wId = sp.guaranteedHighTier && rng() < 0.5 ? 'm24_dmr' : pickWeapon();
      pushLoot(sp.x, sp.z, sp.compound, {
        category: 'weapon',
        rarity: WEAPON_RARITY[wId],
        weaponId: wId,
        ammoInMag: WEAPONS[wId].magSize,
      }, sp.y);
    } else if (roll < 0.5) {
      const aType = ammoPool[Math.floor(rng() * ammoPool.length)];
      pushLoot(sp.x, sp.z, sp.compound, {
        category: 'ammo',
        rarity: aType === '7.62mm' ? 'elite' : 'standard',
        ammoType: aType,
        amount: pickAmmoAmt(aType),
      }, sp.y);
    } else if (roll < 0.72) {
      const mId = medicalPool[Math.floor(rng() * medicalPool.length)];
      const def = STACK_ITEMS[mId];
      pushLoot(sp.x, sp.z, sp.compound, {
        category: 'medical',
        rarity: def.rarity,
        stackItemId: mId,
        amount: mId === 'bandage' ? 2 : 1,
      }, sp.y);
    } else if (roll < 0.87) {
      const eqId = sp.guaranteedHighTier
        ? (`${rng() < 0.5 ? 'vest' : 'helmet'}_lv3` as EquipmentItemId)
        : pickEquipment();
      pushLoot(sp.x, sp.z, sp.compound, {
        category: 'equipment',
        rarity: EQUIPMENT_ITEMS[eqId].rarity,
        equipmentId: eqId,
      }, sp.y);
    } else {
      const uId = utilityPool[Math.floor(rng() * utilityPool.length)];
      const def = STACK_ITEMS[uId];
      pushLoot(sp.x, sp.z, sp.compound, {
        category: 'utility',
        rarity: def.rarity,
        stackItemId: uId,
        amount: 1,
      }, sp.y);
    }
  }

  // Silence unused pool warnings cleanly
  void weaponsPool;
  void equipPool;
  void getTerrainHeight;

  return { seed, items };
}

/** Create a brand-new dropped weapon item carrying its exact remaining magazine ammo */
export function createDroppedWeaponItem(
  weaponId: WeaponId,
  ammoInMag: number,
  x: number,
  y: number,
  z: number,
): WorldLootItem {
  return {
    uid: nextLootUid('drop_w'),
    category: 'weapon',
    rarity: WEAPON_RARITY[weaponId],
    position: [x, y + 0.3, z],
    compound: 'DROPPED GEAR',
    collected: false,
    weaponId,
    ammoInMag,
  };
}

/** Create a dropped stackable item (medical or utility) */
export function createDroppedStackItem(
  stackItemId: StackItemId,
  amount: number,
  x: number,
  y: number,
  z: number,
): WorldLootItem {
  return {
    uid: nextLootUid('drop_i'),
    category: STACK_ITEMS[stackItemId].category,
    rarity: STACK_ITEMS[stackItemId].rarity,
    position: [x, y + 0.3, z],
    compound: 'DROPPED GEAR',
    collected: false,
    stackItemId,
    amount,
  };
}

/** Create a dropped equipment item (vest/helmet/backpack) */
export function createDroppedEquipmentItem(
  equipmentId: EquipmentItemId,
  x: number,
  y: number,
  z: number,
): WorldLootItem {
  return {
    uid: nextLootUid('drop_e'),
    category: 'equipment',
    rarity: EQUIPMENT_ITEMS[equipmentId].rarity,
    position: [x, y + 0.3, z],
    compound: 'DROPPED GEAR',
    collected: false,
    equipmentId,
  };
}

/** Create a dropped ammo stack */
export function createDroppedAmmoItem(
  ammoType: AmmoType,
  amount: number,
  x: number,
  y: number,
  z: number,
): WorldLootItem {
  return {
    uid: nextLootUid('drop_a'),
    category: 'ammo',
    rarity: ammoType === '7.62mm' ? 'elite' : 'standard',
    position: [x, y + 0.3, z],
    compound: 'DROPPED GEAR',
    collected: false,
    ammoType,
    amount,
  };
}
