import React, { useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Apple,
  ArrowUpCircle,
  BedDouble,
  Check,
  CloudLightning,
  CloudRain,
  Compass,
  Copy,
  Crown,
  Eye,
  Flame,
  Gamepad2,
  Gift,
  Hammer,
  Heart,
  LogOut,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Pause,
  Play,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {
  canAfford,
  ISLAND_MAPS,
  ResourceKey,
  STRUCTURE_ORDER,
  STRUCTURE_RECIPES,
  StructureKind,
} from '../shared/types.ts';
import { HudSnapshot, SurvivalGameEngine, ToastNotice } from '../game/engine.ts';
import { CHARACTER_PORTRAITS } from '../game/portraits.ts';
import { Minimap } from './Minimap.tsx';
import { TouchControls } from './TouchControls.tsx';

interface GameHudProps {
  engine: SurvivalGameEngine | null;
  hud: HudSnapshot;
  toasts: ToastNotice[];
  muted: boolean;
  isFullscreen: boolean;
  showTouchControls: boolean;
  hasModalOpen: boolean;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onToggleTouchControls: () => void;
  onOpenPause: () => void;
  onOpenMap: () => void;
  onOpenCraft: () => void;
  onSelectBuild: (kind: StructureKind | null) => void;
  onPlaceBuild: () => void;
  onEatFood: () => void;
  onInteract: () => void;
  onUpgradeNearby: () => void;
  onRepairNearby: () => void;
  onToggleRestOrSit: () => void;
  onRoastFood: () => void;
  onSleepUntilDawn: () => void;
  onQuickPing: (text: string) => void;
  onGiftCompanion: () => void;
  onStartMatch: () => void;
  onCycleSpectate: () => void;
  onTouchMove: (dx: number, dy: number) => void;
  onTouchAttackHeld: (held: boolean) => void;
  onTouchDash: () => void;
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
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <rect x="2" y="5" width="14" height="8" rx="3" fill="#c2854c" stroke="#4a2b10" strokeWidth="1.5" />
          <circle cx="13" cy="9" r="2.2" fill="#e8ba84" />
        </svg>
      );
    case 'stone':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <polygon points="3,13 5,5 11,3 15,8 14,14 6,15" fill="#9ca3af" stroke="#374151" strokeWidth="1.5" />
        </svg>
      );
    case 'food':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <circle cx="9" cy="10" r="5.5" fill="#fb7185" stroke="#881337" strokeWidth="1.4" />
          <path d="M9 4.5 C9.5 2, 12 2, 13 3.5" fill="none" stroke="#4ade80" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'iron':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <polygon points="3,12 6,5 12,5 15,12" fill="#e0a472" stroke="#52321b" strokeWidth="1.5" />
        </svg>
      );
    case 'crystal':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <polygon points="9,2 14,9 9,16 4,9" fill="#c084fc" stroke="#581c87" strokeWidth="1.4" />
        </svg>
      );
    case 'gold':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <circle cx="9" cy="9" r="6" fill="#f5be3b" stroke="#78450a" strokeWidth="1.5" />
          <circle cx="9" cy="9" r="2.8" fill="#fef08a" />
        </svg>
      );
    case 'relics':
      return (
        <svg viewBox="0 0 18 18" className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
          <polygon points="9,2 11.5,7 16.5,7.5 12.5,11 13.8,16 9,13.2 4.2,16 5.5,11 1.5,7.5 6.5,7" fill="#38bdf8" stroke="#0c4a6e" strokeWidth="1.3" />
        </svg>
      );
  }
};

const QUICK_PINGS = ['Help here!', 'Found Treasure!', 'Build base here!', 'Regroup!'];

const RESOURCE_LIST: Array<[ResourceKey, string]> = [
  ['wood', 'Wood'],
  ['stone', 'Stone'],
  ['food', 'Food'],
  ['iron', 'Iron'],
  ['crystal', 'Crystal'],
  ['gold', 'Gold'],
];

export const GameHud: React.FC<GameHudProps> = ({
  engine,
  hud,
  toasts,
  muted,
  isFullscreen,
  showTouchControls,
  hasModalOpen,
  onToggleMute,
  onToggleFullscreen,
  onToggleTouchControls,
  onOpenPause,
  onOpenMap,
  onOpenCraft,
  onSelectBuild,
  onPlaceBuild,
  onEatFood,
  onInteract,
  onUpgradeNearby,
  onRepairNearby,
  onToggleRestOrSit,
  onRoastFood,
  onSleepUntilDawn,
  onQuickPing,
  onGiftCompanion,
  onStartMatch,
  onCycleSpectate,
  onTouchMove,
  onTouchAttackHeld,
  onTouchDash,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [showPingMenu, setShowPingMenu] = useState(false);
  const [mayaImgError, setMayaImgError] = useState(false);
  const currentIsland = ISLAND_MAPS[hud.currentIslandIndex] ?? ISLAND_MAPS[0];

  const match = hud.match;
  const renderGoalOrMatchBanner = (compact: boolean) => {
    if (hud.mode === 'multiplayer' && match) {
      return (
        <div className="pointer-events-auto flex flex-col items-center gap-1 max-w-full">
          <div
            className={`flex items-center flex-wrap justify-center gap-1.5 sm:gap-2 rounded-lg border shadow-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 ${
              match.phase === 'active'
                ? 'bg-[#201215]/95 border-[#fb7185]/45 text-[#ffe4e6]'
                : 'bg-[#121c24]/95 border-[#38bdf8]/45 text-[#e0f2fe]'
            }`}
          >
            <Swords
              className={`w-3.5 h-3.5 shrink-0 ${
                match.phase === 'active' ? 'text-[#fb7185]' : 'text-[#38bdf8]'
              }`}
            />
            {match.phase === 'waiting' && (
              <>
                <span className="text-[11px] sm:text-xs font-display font-bold whitespace-nowrap">
                  PvP Arena {hud.roomCode} · Waiting for Rivals ({match.totalPlayers})
                </span>
                <button
                  type="button"
                  onClick={copyRoomInvite}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#081a24] text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedCode ? 'Copied!' : 'Invite'}</span>
                </button>
              </>
            )}

            {match.phase === 'countdown' && (
              <>
                <span className="text-[11px] sm:text-xs font-display font-bold whitespace-nowrap">
                  Battle in {match.countdownSec}s · {match.totalPlayers} Survivors
                </span>
                <button
                  type="button"
                  onClick={onStartMatch}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#f5b841] hover:bg-[#fbca5c] text-[#171108] text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Start Now</span>
                </button>
              </>
            )}

            {match.phase === 'active' && (
              <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono-num font-bold whitespace-nowrap">
                <span className="text-[#fda4af]">
                  Alive {match.aliveCount}/{match.totalPlayers}
                </span>
                <span className="text-[#f5e6cc]/35" aria-hidden="true">·</span>
                <span className="text-[#f5b841]">Kills {hud.localKills}</span>
                {!compact && (
                  <>
                    <span className="text-[#f5e6cc]/35" aria-hidden="true">·</span>
                    <span className="text-[#c084fc]">
                      Zone {match.zone.phase}{' '}
                      {match.zone.radius > match.zone.targetRadius + 8 ? '(Shrinking)' : ''}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {hud.outsideSafeZone && !hud.isSpectating && match.phase === 'active' && (
            <div className="flex items-center gap-1.5 bg-[#450a0a]/95 border border-[#f87171]/70 rounded-lg px-3 py-1 text-[11px] sm:text-xs font-bold text-[#fee2e2] shadow-lg">
              <AlertTriangle className="w-3.5 h-3.5 text-[#fca5a5] shrink-0" />
              <span>
                OUTSIDE SAFE ZONE! Move inside (-{match.zone.damagePerSec} HP/s)
              </span>
            </div>
          )}
        </div>
      );
    }

    if (hud.mode === 'solo' && hud.activeQuest) {
      const q = hud.activeQuest;
      const canVoyage = hud.unlockedIslands.length > 1;
      return (
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 bg-[#15120f]/94 border border-[#f5b841]/45 rounded-xl px-2.5 py-1.5 sm:px-3.5 sm:py-2 shadow-lg max-w-[94vw] sm:max-w-[540px]">
          <button
            type="button"
            onClick={onOpenMap}
            title="Open Sea Charts & Story Progress"
            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
          >
            <div
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: q.isEndgameBounty ? '#2c1824' : '#261e12',
                borderColor: q.isEndgameBounty ? 'rgba(251,113,133,0.45)' : 'rgba(245,184,65,0.45)',
              }}
            >
              {q.isEndgameBounty ? (
                <Sparkles className="w-3.5 h-3.5 text-[#fb7185]" />
              ) : (
                <Crown className="w-3.5 h-3.5 text-[#f5b841]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="text-[9px] sm:text-[10px] font-mono-num font-bold uppercase tracking-wider shrink-0"
                  style={{ color: currentIsland.accentColor }}
                >
                  {q.chapterTag}
                </span>
                <span className="text-[#f5e6cc]/30 text-[10px]" aria-hidden="true">·</span>
                <span className="text-[11px] sm:text-xs font-display font-bold text-[#fff6e5] truncate group-hover:text-[#fde68a] transition-colors">
                  {q.title}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[#cfc2ad] leading-tight">
                <span className="truncate">{q.objective}</span>
                <span className="font-mono-num font-bold text-[#fde68a] shrink-0">
                  [{q.progressText}]
                </span>
              </div>
            </div>
          </button>

          {canVoyage && (
            <button
              type="button"
              onClick={onOpenMap}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#fb7185] hover:bg-[#fda4af] text-[#1f070c] text-[10px] sm:text-[11px] font-display font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Anchor className="w-3 h-3" />
              <span>{compact ? 'Sail' : 'Sail Map'}</span>
            </button>
          )}
        </div>
      );
    }

    if (hud.mode === 'solo' && hud.soloGoalText) {
      return (
        <button
          type="button"
          onClick={onOpenMap}
          title="Open Island Map to locate Ancient Relics & Sun Beacon"
          className="pointer-events-auto flex items-center gap-1.5 bg-[#15120f]/92 hover:bg-[#1f1a14] border border-[#f5b841]/40 rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 shadow-md transition-colors cursor-pointer max-w-[92vw]"
        >
          <Compass className="w-3.5 h-3.5 text-[#f5b841] shrink-0" />
          <span className="text-[10px] sm:text-xs font-display font-bold text-[#fde68a] truncate">
            {hud.soloGoalText}
          </span>
        </button>
      );
    }

    return null;
  };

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
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-hud p-2 sm:p-3.5 md:p-4">
      {/* TOP BAR AREA */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left: Vitals & Day/Biome Readout + Captain Maya Companion Card */}
          <div className="flex flex-col gap-1.5 shrink-0">
            <div className="pointer-events-auto bg-[#15120f]/92 border border-[#f5e6cc]/16 rounded-xl px-2.5 py-2 sm:px-3.5 sm:py-2.5 w-[156px] sm:w-60 shadow-lg">
              {/* Health */}
              <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-1.5">
                <Heart className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#fb7185] shrink-0 fill-current" />
                <div className="flex-1 h-2 sm:h-2.5 bg-[#29221d] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#fb7185] transition-[width] duration-150"
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
                <span className="text-[10px] sm:text-[11px] font-mono-num text-[#f5efe6] w-9 sm:w-12 text-right">
                  {hud.hp}/{hud.maxHp}
                </span>
              </div>

              {/* Hunger */}
              <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-1.5">
                <Apple className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#4ade80] shrink-0" />
                <div className="flex-1 h-2 sm:h-2.5 bg-[#29221d] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#4ade80] transition-[width] duration-150"
                    style={{ width: `${hungerPct}%` }}
                  />
                </div>
                <span className="text-[10px] sm:text-[11px] font-mono-num text-[#d8d0c4] w-9 sm:w-12 text-right">
                  {hud.hunger}%
                </span>
              </div>

              {/* Stamina */}
              <div className="flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2">
                <Flame className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#f5b841] shrink-0" />
                <div className="flex-1 h-1.5 bg-[#29221d] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#f5b841] transition-[width] duration-100"
                    style={{ width: `${staminaPct}%` }}
                  />
                </div>
                <span className="text-[10px] sm:text-[11px] font-mono-num text-[#b8afa2] w-9 sm:w-12 text-right">
                  {hud.stamina}
                </span>
              </div>

              {/* Day / Weather / Biome line */}
              <div className="flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] font-medium text-[#d8cdbc] pt-1 border-t border-[#f5e6cc]/10 truncate">
                {hud.weather === 'storm' ? (
                  <CloudLightning className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#38bdf8] shrink-0" />
                ) : hud.weather === 'rain' ? (
                  <CloudRain className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#7dd3fc] shrink-0" />
                ) : isNight ? (
                  <Moon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#a78bfa] shrink-0" />
                ) : (
                  <Sun className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#f5b841] shrink-0" />
                )}
                <span className="font-mono-num shrink-0">D{hud.dayNumber}</span>
                <span aria-hidden="true">·</span>
                <span className="hidden sm:inline shrink-0">{getTimeLabel(hud.timeOfDay)}</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="truncate text-[#f5efe6]">
                  {hud.mode === 'solo' ? currentIsland.name : hud.currentBiome}
                </span>
              </div>

              {(hud.sheltered || hud.nearFire) && (
                <div className="flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-[#4ade80] mt-1 truncate">
                  <Shield className="w-3 h-3 shrink-0" />
                  <span className="truncate">{hud.sheltered ? 'Sheltered · Healing' : 'Warm Fire · Healing'}</span>
                </div>
              )}
            </div>

            {/* Captain Maya Companion Bond Mini-Card (Solo mode once rescued) */}
            {hud.mode === 'solo' && hud.companion?.rescued && (
              <div className="pointer-events-auto flex items-center justify-between gap-2 bg-[#1b1216]/94 border border-[#fb7185]/45 rounded-xl px-2 py-1.5 sm:px-2.5 w-[168px] sm:w-60 shadow-lg">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full overflow-hidden border border-[#fb7185]/70 bg-[#2d1822] shrink-0 flex items-center justify-center">
                  {!mayaImgError ? (
                    <img
                      src={CHARACTER_PORTRAITS.maya}
                      alt="Captain Maya portrait"
                      referrerPolicy="no-referrer"
                      onError={() => setMayaImgError(true)}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <Heart className="w-4 h-4 text-[#fb7185] fill-current" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-[10px] sm:text-[11px] font-display font-bold text-[#ffe4e6]">
                    <Heart className="w-3 h-3 text-[#fb7185] fill-current shrink-0" />
                    <span className="truncate">Maya · Lv {hud.companion.bondLevel}</span>
                  </div>
                  <div className="mt-1 h-1.5 bg-[#331a22] rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#fb7185] transition-[width] duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((hud.companion.bondXp / Math.max(1, hud.companion.bondXpNext)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!hud.canGiftMaya}
                  onClick={onGiftCompanion}
                  title="Gift 2 Food to Captain Maya (+35 Bond XP & Heal)"
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#fb7185] hover:bg-[#fda4af] disabled:bg-[#2c1c22] disabled:text-[#8f717a] text-[#1f070c] text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Gift className="w-3 h-3" />
                  <span>Gift</span>
                </button>
              </div>
            )}
          </div>

          {/* Desktop Top-Center: Resource Readout Bar + Toasts */}
          <div className="hidden md:flex flex-col items-center gap-2 max-w-[560px]">
            <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-x-3.5 gap-y-1 bg-[#15120f]/92 border border-[#f5e6cc]/16 rounded-xl px-4 py-2 shadow-lg">
              {RESOURCE_LIST.map(([key, label]) => (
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

            {/* Desktop Goal / PvP Battle Royale Match Banner */}
            {renderGoalOrMatchBanner(false)}

            {/* Desktop Toasts */}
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

          {/* Top-Right: Controls + Minimap */}
          <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2 shrink-0">
            <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap justify-end">
              {hud.mode === 'multiplayer' && hud.roomCode && (
                <button
                  type="button"
                  onClick={copyRoomInvite}
                  title="Copy multiplayer invite link"
                  className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#15120f]/92 border border-[#38bdf8]/40 text-[11px] sm:text-xs font-mono-num font-bold text-[#7dd3fc] hover:bg-[#1e2932] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{hud.roomCode}</span>
                  <span className="text-[#94a3b8]">({hud.onlinePlayers.length})</span>
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-[#4ade80]" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-80" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="p-2 rounded-lg bg-[#15120f]/92 border border-[#f5e6cc]/16 text-[#e8decb] hover:border-[#f5b841] transition-colors cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4 text-[#34d399]" />
                ) : (
                  <Maximize2 className="w-4 h-4 text-[#e8decb]" />
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTouchControls}
                aria-label={showTouchControls ? 'Hide touch controls' : 'Show touch controls'}
                title={showTouchControls ? 'Hide on-screen joystick' : 'Show on-screen joystick'}
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                  showTouchControls
                    ? 'bg-[#2a2114]/95 border-[#f5b841]/70 text-[#f5b841]'
                    : 'bg-[#15120f]/92 border-[#f5e6cc]/16 text-[#e8decb] hover:border-[#f5b841]'
                }`}
              >
                <Gamepad2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                className="p-2 rounded-lg bg-[#15120f]/92 border border-[#f5e6cc]/16 text-[#e8decb] hover:border-[#f5b841] transition-colors cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#fb7185]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#f5b841]" />
                )}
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

            {/* Compact Map button on narrow phones, full Minimap on tablet/desktop */}
            <div className="relative flex flex-col items-end">
              <div className="hidden md:block">
                <Minimap engine={engine} hud={hud} size={118} interactive onClick={onOpenMap} />
              </div>
              <button
                type="button"
                onClick={onOpenMap}
                className="md:mt-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 md:py-1 md:w-full rounded-lg md:rounded-md bg-[#15120f]/92 border border-[#f5e6cc]/18 text-[11px] font-semibold text-[#e2d6c3] hover:border-[#f5b841] transition-colors cursor-pointer whitespace-nowrap"
              >
                <MapIcon className="w-3.5 h-3.5 text-[#f5b841]" />
                <span>
                  {hud.mode === 'solo'
                    ? `Voyage · ${hud.currentIslandIndex + 1}/4`
                    : `Map · ${hud.discoveredLandmarks.length}/5`}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile/Tablet Compact Resource Strip + Toasts (below top row so zero overlap) */}
        <div className="flex md:hidden flex-col items-center gap-1.5 w-full">
          <div className="pointer-events-auto max-w-full overflow-x-auto flex items-center gap-2.5 bg-[#15120f]/90 border border-[#f5e6cc]/15 rounded-lg px-3 py-1.5 shadow-md">
            {RESOURCE_LIST.map(([key, label]) => (
              <div key={key} className="flex items-center gap-1 shrink-0" title={label}>
                <ResourceIcon kind={key} />
                <span className="text-[11px] font-mono-num font-bold text-[#fff5e4]">
                  {hud.inventory[key]}
                </span>
              </div>
            ))}
            <div className="h-3.5 w-px bg-[#f5e6cc]/18 shrink-0" aria-hidden="true" />
            <div className="flex items-center gap-1 shrink-0" title="Ancient Island Relics">
              <ResourceIcon kind="relics" />
              <span className="text-[11px] font-mono-num font-bold text-[#7dd3fc]">
                {hud.inventory.relics}/3
              </span>
            </div>
          </div>

          {/* Mobile Goal / PvP Battle Royale Match Banner */}
          {renderGoalOrMatchBanner(true)}

          {toasts.length > 0 && (
            <div className="flex flex-col items-center gap-1 max-w-[92vw]">
              {toasts.slice(-1).map((t) => (
                <div
                  key={t.id}
                  className="bg-[#15120f]/95 border border-[#f5e6cc]/20 rounded-lg px-3 py-1.5 text-center shadow-lg"
                  style={{ borderBottomColor: t.accent, borderBottomWidth: '2px' }}
                >
                  <div className="text-[11px] font-display font-bold text-[#fff6e5]">{t.title}</div>
                  {t.detail && (
                    <div className="text-[10px] text-[#cfc3b0] mt-0.5 line-clamp-1">{t.detail}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM AREA: Spectator Bar OR Context Action Card + Mobile Touch Controls + Scrollable Build Dock */}
      {hud.isSpectating ? (
        <div className="flex flex-col items-center gap-2 w-full pb-2">
          <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-3 bg-[#15120f]/95 border border-[#38bdf8]/50 rounded-xl px-4 py-2.5 shadow-2xl max-w-[94vw]">
            <div className="flex items-center gap-2.5">
              <Eye className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <div>
                <div className="text-xs sm:text-sm font-display font-bold text-[#fff6e5]">
                  Eliminated · Spectating {hud.spectateTargetName ?? 'Island Survivors'}
                </div>
                <div className="text-[10px] sm:text-xs text-[#b8c4ce] font-mono-num">
                  {hud.match?.aliveCount ?? 0} Survivors Alive · Your Kills: {hud.localKills}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onCycleSpectate}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#081a24] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Switch Survivor</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1.5 sm:gap-2 w-full">
          {/* Active Sitting Behind Bonfire OR Resting Inside Cabin Bar */}
          {hud.activity !== 'active' && (
            <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-2 sm:gap-3 bg-[#15120f]/95 border border-[#f5b841]/55 rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 shadow-2xl max-w-full">
              <div className="flex items-center gap-2">
                {hud.activity === 'sitting_fire' ? (
                  <Flame className="w-4 h-4 text-[#fb923c] shrink-0" />
                ) : (
                  <BedDouble className="w-4 h-4 text-[#f5b841] shrink-0" />
                )}
                <div>
                  <div className="text-xs font-display font-bold text-[#fff6e5]">
                    {hud.activity === 'sitting_fire'
                      ? `Sitting Behind ${hud.activityTargetName ?? 'Bonfire'}`
                      : `Resting Inside ${hud.activityTargetName ?? 'Your Cabin'}`}
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-[#cfc2ad] hidden sm:block">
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
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-40 text-[#1b1008] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Roast (+38 HP)</span>
                </button>
              )}

              {hud.canSleepToDawn && (
                <button
                  type="button"
                  onClick={onSleepUntilDawn}
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#6366f1] hover:bg-[#818cf8] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Sleep to Dawn</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleRestOrSit}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#2a241e] hover:bg-[#3a3128] text-[#f5efe6] text-xs font-semibold border border-[#f5e6cc]/16 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{hud.activity === 'sitting_fire' ? 'Stand Up' : 'Step Outside'}</span>
              </button>
            </div>
          )}

          {/* Nearby Structure Context Action / Upgrade / Repair Card */}
          {hud.activity === 'active' && hud.nearbyStructure && (
            <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-2 bg-[#15120f]/95 border border-[#f5b841]/45 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 shadow-xl max-w-full">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-display font-bold text-[#fff6e5] truncate">
                  {hud.nearbyStructure.name} · Lv {hud.nearbyStructure.level}
                </div>
                <div className="text-[10px] sm:text-[11px] text-[#c7baa5] font-mono-num">
                  HP {hud.nearbyStructure.hp}/{hud.nearbyStructure.maxHp}
                  {hud.nearbyStructure.upgradeCost
                    ? ` · Next: ${formatCostShort(hud.nearbyStructure.upgradeCost)}`
                    : ' · Max'}
                </div>
              </div>

              {hud.nearbyStructure.kind === 'campfire' && (
                <button
                  type="button"
                  onClick={onToggleRestOrSit}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#ea580c] hover:bg-[#f97316] text-white text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Sit</span>
                </button>
              )}

              {hud.nearbyStructure.kind === 'house' && (
                <button
                  type="button"
                  onClick={onToggleRestOrSit}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#081a24] text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <BedDouble className="w-3.5 h-3.5" />
                  <span>Rest</span>
                </button>
              )}

              {hud.nearbyStructure.needsRepair && (
                <button
                  type="button"
                  onClick={onRepairNearby}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#243b30] hover:bg-[#2d4d3e] text-[#a7f3d0] text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Repair</span>
                </button>
              )}

              {hud.nearbyStructure.upgradeCost && (
                <button
                  type="button"
                  disabled={!hud.nearbyStructure.canUpgrade}
                  onClick={onUpgradeNearby}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] disabled:opacity-40 text-[#18120a] text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  <span>Upgrade</span>
                </button>
              )}
            </div>
          )}

          {/* Active Build Mode Hint Banner with instant Place button for touch */}
          {hud.buildModeKind && (
            <div className="pointer-events-auto flex items-center flex-wrap justify-center gap-2 bg-[#15120f]/95 border border-[#34d399]/55 rounded-lg px-3 py-1.5 text-[11px] sm:text-xs text-[#d1fae5] max-w-full">
              <span>
                Placing <strong>{STRUCTURE_RECIPES[hud.buildModeKind].name}</strong>
                <span className="hidden sm:inline"> — Tap or click land to build</span>
              </span>
              <button
                type="button"
                onClick={onPlaceBuild}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#10b981] hover:bg-[#34d399] text-[#052e16] font-bold cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Place Here</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectBuild(null)}
                className="px-2.5 py-1 rounded bg-[#27201b] hover:bg-[#3a2f27] text-[#f5efe6] font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Mobile Touch Controls (Joystick + Thumb Action Cluster) */}
          {showTouchControls && !hasModalOpen && (
            <TouchControls
              hud={hud}
              onMove={onTouchMove}
              onAttackHeld={onTouchAttackHeld}
              onDash={onTouchDash}
              onInteract={onInteract}
              onPlaceBuild={onPlaceBuild}
              onToggleRestOrSit={onToggleRestOrSit}
            />
          )}

          {/* Main Bottom Build & Quick Action Dock (horizontally scrollable on narrow mobile screens) */}
          <div className="pointer-events-auto relative max-w-full bg-[#15120f]/94 border border-[#f5e6cc]/18 rounded-xl p-1.5 sm:p-2 shadow-xl">
            <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap sm:justify-center max-w-[calc(100vw-1rem)]">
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
                    className={`flex flex-col items-start px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg border text-left transition-all cursor-pointer shrink-0 min-w-[68px] sm:min-w-[78px] ${
                      active
                        ? 'bg-[#2a2318] border-[#f5b841] text-[#fff6e5]'
                        : affordable
                          ? 'bg-[#1d1814] border-[#f5e6cc]/14 text-[#f5efe6] hover:border-[#f5b841]/60'
                          : 'bg-[#161310] border-[#f5e6cc]/8 text-[#7e7568] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full gap-1">
                      <span className="text-[10px] sm:text-[11px] font-display font-bold whitespace-nowrap">
                        {recipe.name}
                      </span>
                      <span className="hidden sm:inline text-[10px] font-mono-num text-[#a39684]">
                        {recipe.hotkey}
                      </span>
                    </div>
                    <span className="text-[9px] sm:text-[10px] font-mono-num text-[#b8aa96] whitespace-nowrap">
                      {formatCostShort(recipe.costs[0])}
                    </span>
                  </button>
                );
              })}

              <div className="h-7 w-px bg-[#f5e6cc]/15 mx-0.5 shrink-0" aria-hidden="true" />

              {/* Quick Actions: Eat Food, Craft Gear, Multiplayer Ping */}
              <button
                type="button"
                onClick={onEatFood}
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-[#1a2e22] hover:bg-[#23402e] border border-[#4ade80]/30 text-[11px] sm:text-xs font-semibold text-[#bbf7d0] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Apple className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#4ade80]" />
                <span>Eat</span>
              </button>

              <button
                type="button"
                onClick={onOpenCraft}
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-[#282017] hover:bg-[#382d1f] border border-[#f5b841]/35 text-[11px] sm:text-xs font-semibold text-[#fde68a] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Hammer className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f5b841]" />
                <span>Craft</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPingMenu((v) => !v)}
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-[#182630] hover:bg-[#213544] border border-[#38bdf8]/35 text-[11px] sm:text-xs font-semibold text-[#bae6fd] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#38bdf8]" />
                <span>Ping</span>
              </button>
            </div>

            {showPingMenu && (
              <div className="absolute bottom-full right-2 mb-2 bg-[#15120f] border border-[#f5e6cc]/20 rounded-xl p-1.5 shadow-2xl flex flex-col gap-1 min-w-[150px] z-30">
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
      )}
    </div>
  );
};
