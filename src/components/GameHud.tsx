import React, { useState } from 'react';
import {
  Apple,
  ArrowUpCircle,
  BedDouble,
  Check,
  CloudLightning,
  CloudRain,
  Copy,
  Flame,
  Hammer,
  Heart,
  LogOut,
  Map as MapIcon,
  MessageSquare,
  Moon,
  Pause,
  Shield,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {
  canAfford,
  ResourceKey,
  STRUCTURE_ORDER,
  STRUCTURE_RECIPES,
  StructureKind,
} from '../shared/types.ts';
import { HudSnapshot, SurvivalGameEngine, ToastNotice } from '../game/engine.ts';
import { Minimap } from './Minimap.tsx';

interface GameHudProps {
  engine: SurvivalGameEngine | null;
  hud: HudSnapshot;
  toasts: ToastNotice[];
  muted: boolean;
  onToggleMute: () => void;
  onOpenPause: () => void;
  onOpenMap: () => void;
  onOpenCraft: () => void;
  onSelectBuild: (kind: StructureKind | null) => void;
  onEatFood: () => void;
  onUpgradeNearby: () => void;
  onRepairNearby: () => void;
  onToggleRestOrSit: () => void;
  onRoastFood: () => void;
  onSleepUntilDawn: () => void;
  onQuickPing: (text: string) => void;
}

function getTimeLabel(t: number): string {
  if (t >= 0.23 && t < 0.42) return 'Morning';
  if (t >= 0.42 && t < 0.66) return 'Midday';
  if (t >= 0.66 && t < 0.8) return 'Sunset';
  return 'Night';
}

function formatCostShort(cost: Partial<Record<ResourceKey, number>>): string {
  const shortNames: Record<ResourceKey, string> = {
    wood: 'W',
    stone: 'S',
    food: 'F',
    iron: 'Fe',
    crystal: 'Cr',
    gold: 'G',
  };
  return Object.entries(cost)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${v}${shortNames[k as ResourceKey]}`)
    .join(' ');
}

const ResourceIcon: React.FC<{ kind: ResourceKey | 'relics' }> = ({ kind }) => {
  switch (kind) {
    case 'wood':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <rect x="2" y="5" width="14" height="8" rx="3" fill="#c2854c" stroke="#4a2b10" strokeWidth="1.5" />
          <circle cx="13" cy="9" r="2.2" fill="#e8ba84" />
        </svg>
      );
    case 'stone':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <polygon points="3,13 5,5 11,3 15,8 14,14 6,15" fill="#9ca3af" stroke="#374151" strokeWidth="1.5" />
        </svg>
      );
    case 'food':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <circle cx="9" cy="10" r="5.5" fill="#fb7185" stroke="#881337" strokeWidth="1.4" />
          <path d="M9 4.5 C9.5 2, 12 2, 13 3.5" fill="none" stroke="#4ade80" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'iron':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <polygon points="3,12 6,5 12,5 15,12" fill="#e0a472" stroke="#52321b" strokeWidth="1.5" />
        </svg>
      );
    case 'crystal':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <polygon points="9,2 14,9 9,16 4,9" fill="#c084fc" stroke="#581c87" strokeWidth="1.4" />
        </svg>
      );
    case 'gold':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <circle cx="9" cy="9" r="6" fill="#f5be3b" stroke="#78450a" strokeWidth="1.5" />
          <circle cx="9" cy="9" r="2.8" fill="#fef08a" />
        </svg>
      );
    case 'relics':
      return (
        <svg viewBox="0 0 18 18" className="w-4 h-4 shrink-0">
          <polygon points="9,2 11.5,7 16.5,7.5 12.5,11 13.8,16 9,13.2 4.2,16 5.5,11 1.5,7.5 6.5,7" fill="#38bdf8" stroke="#0c4a6e" strokeWidth="1.3" />
        </svg>
      );
  }
};

const QUICK_PINGS = ['Help here!', 'Found Treasure!', 'Build base here!', 'Regroup!'];

export const GameHud: React.FC<GameHudProps> = ({
  engine,
  hud,
  toasts,
  muted,
  onToggleMute,
  onOpenPause,
  onOpenMap,
  onOpenCraft,
  onSelectBuild,
  onEatFood,
  onUpgradeNearby,
  onRepairNearby,
  onToggleRestOrSit,
  onRoastFood,
  onSleepUntilDawn,
  onQuickPing,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [showPingMenu, setShowPingMenu] = useState(false);

  const isNight = hud.timeOfDay < 0.22 || hud.timeOfDay > 0.78;
  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const hungerPct = Math.max(0, Math.min(100, (hud.hunger / hud.maxHunger) * 100));
  const staminaPct = Math.max(0, Math.min(100, (hud.stamina / hud.maxStamina) * 100));

  const copyRoomInvite = () => {
    if (!hud.roomCode) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${hud.roomCode}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {
      navigator.clipboard?.writeText(hud.roomCode!).catch(() => {});
    });
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3.5 md:p-4">
      {/* TOP BAR ROW: Vitals Left | Resources Center | Minimap & Controls Right */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Vitals & Day/Biome Readout */}
        <div className="pointer-events-auto bg-[#15120f]/92 border border-[#f5e6cc]/16 rounded-xl px-3.5 py-2.5 w-60 shadow-lg">
          {/* Health */}
          <div className="flex items-center gap-2 mb-1.5">
            <Heart className="w-3.5 h-3.5 text-[#fb7185] shrink-0 fill-current" />
            <div className="flex-1 h-2.5 bg-[#29221d] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#fb7185] transition-[width] duration-150"
                style={{ width: `${hpPct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono-num text-[#f5efe6] w-12 text-right">
              {hud.hp}/{hud.maxHp}
            </span>
          </div>

          {/* Hunger */}
          <div className="flex items-center gap-2 mb-1.5">
            <Apple className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            <div className="flex-1 h-2.5 bg-[#29221d] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#4ade80] transition-[width] duration-150"
                style={{ width: `${hungerPct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono-num text-[#d8d0c4] w-12 text-right">
              {hud.hunger}%
            </span>
          </div>

          {/* Stamina */}
          <div className="flex items-center gap-2 mb-2">
            <Flame className="w-3.5 h-3.5 text-[#f5b841] shrink-0" />
            <div className="flex-1 h-1.5 bg-[#29221d] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#f5b841] transition-[width] duration-100"
                style={{ width: `${staminaPct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono-num text-[#b8afa2] w-12 text-right">
              {hud.stamina}
            </span>
          </div>

          {/* Clean unboxed Day / Weather / Biome line */}
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#d8cdbc] pt-1 border-t border-[#f5e6cc]/10 truncate">
            {hud.weather === 'storm' ? (
              <CloudLightning className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
            ) : hud.weather === 'rain' ? (
              <CloudRain className="w-3.5 h-3.5 text-[#7dd3fc] shrink-0" />
            ) : isNight ? (
              <Moon className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-[#f5b841] shrink-0" />
            )}
            <span className="font-mono-num">Day {hud.dayNumber}</span>
            <span aria-hidden="true">·</span>
            <span>{getTimeLabel(hud.timeOfDay)}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate text-[#f5efe6]">{hud.currentBiome}</span>
          </div>

          {(hud.sheltered || hud.nearFire) && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4ade80] mt-1">
              <Shield className="w-3 h-3 shrink-0" />
              <span>{hud.sheltered ? 'Sheltered · Healing' : 'Warm Campfire · Healing'}</span>
            </div>
          )}
        </div>

        {/* Top-Center: Resource Readout Bar + Toasts */}
        <div className="flex flex-col items-center gap-2 max-w-[600px]">
          <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-x-3.5 gap-y-1 bg-[#15120f]/92 border border-[#f5e6cc]/16 rounded-xl px-4 py-2 shadow-lg">
            {(
              [
                ['wood', 'Wood'],
                ['stone', 'Stone'],
                ['food', 'Food'],
                ['iron', 'Iron'],
                ['crystal', 'Crystal'],
                ['gold', 'Gold'],
              ] as Array<[ResourceKey, string]>
            ).map(([key, label]) => (
              <div key={key} className="flex items-center gap-1.5" title={label}>
                <ResourceIcon kind={key} />
                <span className="text-xs font-mono-num font-bold text-[#fff5e4]">
                  {hud.inventory[key]}
                </span>
              </div>
            ))}
            <div className="h-4 w-px bg-[#f5e6cc]/18 mx-0.5" aria-hidden="true" />
            <div className="flex items-center gap-1.5" title="Ancient Island Relics (3 to Master Island)">
              <ResourceIcon kind="relics" />
              <span className="text-xs font-mono-num font-bold text-[#7dd3fc]">
                {hud.inventory.relics}/3
              </span>
            </div>
          </div>

          {/* Discovery / Event Toasts */}
          <div className="flex flex-col items-center gap-1.5">
            {toasts.map((t) => (
              <div
                key={t.id}
                className="bg-[#15120f]/95 border border-[#f5e6cc]/20 rounded-lg px-4 py-2 text-center shadow-lg"
                style={{ borderBottomColor: t.accent, borderBottomWidth: '2px' }}
              >
                <div className="text-xs font-display font-bold text-[#fff6e5]">{t.title}</div>
                {t.detail && (
                  <div className="text-[11px] text-[#cfc3b0] mt-0.5">{t.detail}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Top-Right: Minimap + Multiplayer Room / Audio / Pause */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            {hud.mode === 'multiplayer' && hud.roomCode && (
              <button
                type="button"
                onClick={copyRoomInvite}
                title="Copy multiplayer invite link"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#15120f]/92 border border-[#38bdf8]/40 text-xs font-mono-num font-bold text-[#7dd3fc] hover:bg-[#1e2932] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{hud.roomCode}</span>
                <span className="text-[#94a3b8]">({hud.onlinePlayers.length})</span>
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-[#4ade80]" />
                ) : (
                  <Copy className="w-3 h-3 opacity-80" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="p-2 rounded-lg bg-[#15120f]/92 border border-[#f5e6cc]/16 text-[#e8decb] hover:border-[#f5b841] transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#fb7185]" /> : <Volume2 className="w-4 h-4 text-[#f5b841]" />}
            </button>
            <button
              type="button"
              onClick={onOpenPause}
              aria-label="Pause game"
              className="p-2 rounded-lg bg-[#15120f]/92 border border-[#f5e6cc]/16 text-[#e8decb] hover:border-[#f5b841] transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Minimap engine={engine} hud={hud} size={118} interactive onClick={onOpenMap} />
            <button
              type="button"
              onClick={onOpenMap}
              className="mt-1 w-full flex items-center justify-center gap-1 py-1 rounded-md bg-[#15120f]/92 border border-[#f5e6cc]/15 text-[11px] font-semibold text-[#e2d6c3] hover:border-[#f5b841] transition-colors cursor-pointer whitespace-nowrap"
            >
              <MapIcon className="w-3 h-3 text-[#f5b841]" />
              <span>Map (M) · {hud.discoveredLandmarks.length}/5</span>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM ROW: Active Cozy Activity Bar / Nearby Structure Card + Build Dock */}
      <div className="flex flex-col items-center gap-2">
        {/* Active Sitting Behind Bonfire OR Resting Inside Cabin Bar */}
        {hud.activity !== 'active' && (
          <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-3 bg-[#15120f]/95 border border-[#f5b841]/55 rounded-xl px-4 py-2.5 shadow-2xl">
            <div className="flex items-center gap-2">
              {hud.activity === 'sitting_fire' ? (
                <Flame className="w-4 h-4 text-[#fb923c]" />
              ) : (
                <BedDouble className="w-4 h-4 text-[#f5b841]" />
              )}
              <div>
                <div className="text-xs font-display font-bold text-[#fff6e5]">
                  {hud.activity === 'sitting_fire'
                    ? `Sitting Behind ${hud.activityTargetName ?? 'Bonfire'}`
                    : `Resting Inside ${hud.activityTargetName ?? 'Your Cabin'}`}
                </div>
                <div className="text-[11px] text-[#cfc2ad]">
                  {hud.activity === 'sitting_fire'
                    ? 'Warm firelight · Recovering HP & Stamina'
                    : 'Safe from Island Dakats & storms · Rapidly healing'}
                </div>
              </div>
            </div>

            {hud.activity === 'sitting_fire' && (
              <button
                type="button"
                disabled={hud.inventory.food <= 0}
                onClick={onRoastFood}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-40 text-[#1b1008] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Roast Food (+38 HP)</span>
              </button>
            )}

            {hud.canSleepToDawn && (
              <button
                type="button"
                onClick={onSleepUntilDawn}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6366f1] hover:bg-[#818cf8] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Sleep Until Dawn</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleRestOrSit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2a241e] hover:bg-[#3a3128] text-[#f5efe6] text-xs font-semibold border border-[#f5e6cc]/16 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{hud.activity === 'sitting_fire' ? 'Stand Up (R)' : 'Step Outside (R)'}</span>
            </button>
          </div>
        )}

        {/* Nearby Structure Context Action / Upgrade / Repair Card */}
        {hud.activity === 'active' && hud.nearbyStructure && (
          <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-2.5 bg-[#15120f]/95 border border-[#f5b841]/45 rounded-xl px-4 py-2 shadow-xl">
            <div>
              <div className="text-xs font-display font-bold text-[#fff6e5]">
                {hud.nearbyStructure.name} · Lv {hud.nearbyStructure.level}
              </div>
              <div className="text-[11px] text-[#c7baa5] font-mono-num">
                HP {hud.nearbyStructure.hp}/{hud.nearbyStructure.maxHp}
                {hud.nearbyStructure.upgradeCost
                  ? ` · Next: ${formatCostShort(hud.nearbyStructure.upgradeCost)}`
                  : ' · Max Level'}
              </div>
            </div>

            {hud.nearbyStructure.kind === 'campfire' && (
              <button
                type="button"
                onClick={onToggleRestOrSit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ea580c] hover:bg-[#f97316] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Sit by Bonfire (R)</span>
              </button>
            )}

            {hud.nearbyStructure.kind === 'house' && (
              <button
                type="button"
                onClick={onToggleRestOrSit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#081a24] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <BedDouble className="w-3.5 h-3.5" />
                <span>Rest in Cabin (R)</span>
              </button>
            )}

            {hud.nearbyStructure.needsRepair && (
              <button
                type="button"
                onClick={onRepairNearby}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#243b30] hover:bg-[#2d4d3e] text-[#a7f3d0] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Repair (2W)</span>
              </button>
            )}

            {hud.nearbyStructure.upgradeCost && (
              <button
                type="button"
                disabled={!hud.nearbyStructure.canUpgrade}
                onClick={onUpgradeNearby}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] disabled:opacity-40 text-[#18120a] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Upgrade (U)</span>
              </button>
            )}
          </div>
        )}

        {/* Active Build Mode Hint Banner */}
        {hud.buildModeKind && (
          <div className="pointer-events-auto flex items-center gap-3 bg-[#15120f]/95 border border-[#34d399]/50 rounded-lg px-3.5 py-1.5 text-xs text-[#d1fae5]">
            <span>
              Placing <strong>{STRUCTURE_RECIPES[hud.buildModeKind].name}</strong> — Left-click on land to build
            </span>
            <button
              type="button"
              onClick={() => onSelectBuild(null)}
              className="px-2 py-0.5 rounded bg-[#27201b] hover:bg-[#3a2f27] text-[#f5efe6] font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancel (Esc)
            </button>
          </div>
        )}

        {/* Main Bottom Build & Quick Action Dock */}
        <div className="pointer-events-auto relative flex items-center flex-wrap justify-center gap-1.5 bg-[#15120f]/94 border border-[#f5e6cc]/18 rounded-xl p-2 shadow-xl">
          {/* 6 Structure Build Slots */}
          {STRUCTURE_ORDER.map((kind) => {
            const recipe = STRUCTURE_RECIPES[kind];
            const affordable = canAfford(hud.inventory, recipe.costs[0]);
            const active = hud.buildModeKind === kind;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onSelectBuild(kind)}
                title={`${recipe.name}: ${recipe.description}`}
                className={`flex flex-col items-start px-2.5 py-1.5 rounded-lg border text-left transition-all cursor-pointer min-w-[78px] ${
                  active
                    ? 'bg-[#2a2318] border-[#f5b841] text-[#fff6e5]'
                    : affordable
                      ? 'bg-[#1d1814] border-[#f5e6cc]/14 text-[#f5efe6] hover:border-[#f5b841]/60'
                      : 'bg-[#161310] border-[#f5e6cc]/8 text-[#7e7568] opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between w-full gap-1">
                  <span className="text-[11px] font-display font-bold whitespace-nowrap">
                    {recipe.name}
                  </span>
                  <span className="text-[10px] font-mono-num text-[#a39684]">
                    {recipe.hotkey}
                  </span>
                </div>
                <span className="text-[10px] font-mono-num text-[#b8aa96] whitespace-nowrap">
                  {formatCostShort(recipe.costs[0])}
                </span>
              </button>
            );
          })}

          <div className="h-8 w-px bg-[#f5e6cc]/15 mx-1 hidden sm:block" aria-hidden="true" />

          {/* Quick Actions: Eat Food, Craft Gear, Multiplayer Ping */}
          <button
            type="button"
            onClick={onEatFood}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1a2e22] hover:bg-[#23402e] border border-[#4ade80]/30 text-xs font-semibold text-[#bbf7d0] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Apple className="w-4 h-4 text-[#4ade80]" />
            <span>Eat (F)</span>
          </button>

          <button
            type="button"
            onClick={onOpenCraft}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#282017] hover:bg-[#382d1f] border border-[#f5b841]/35 text-xs font-semibold text-[#fde68a] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Hammer className="w-4 h-4 text-[#f5b841]" />
            <span>Craft (C)</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowPingMenu((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#182630] hover:bg-[#213544] border border-[#38bdf8]/35 text-xs font-semibold text-[#bae6fd] transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 text-[#38bdf8]" />
              <span>Ping</span>
            </button>

            {showPingMenu && (
              <div className="absolute bottom-full right-0 mb-2 bg-[#15120f] border border-[#f5e6cc]/20 rounded-xl p-1.5 shadow-2xl flex flex-col gap-1 min-w-[150px]">
                {QUICK_PINGS.map((msg) => (
                  <button
                    key={msg}
                    type="button"
                    onClick={() => {
                      onQuickPing(msg);
                      setShowPingMenu(false);
                    }}
                    className="px-3 py-1.5 rounded-lg text-left text-xs font-medium text-[#f5efe6] hover:bg-[#242f38] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {msg}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
