import React, { useEffect, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Crown,
  Hammer,
  Play,
  RotateCcw,
  Skull,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  canAfford,
  CRAFT_RECIPES,
  CraftItemRecipe,
  LANDMARKS,
  ResourceKey,
} from '../shared/types.ts';
import { HudSnapshot, SurvivalGameEngine } from '../game/engine.ts';
import { Minimap } from './Minimap.tsx';

function formatCostFull(cost: Partial<Record<ResourceKey, number>>): string {
  return Object.entries(cost)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${v} ${k.charAt(0).toUpperCase() + k.slice(1)}`)
    .join(' · ');
}

interface CraftModalProps {
  hud: HudSnapshot;
  onCraft: (id: CraftItemRecipe['id']) => void;
  onClose: () => void;
}

export const CraftModal: React.FC<CraftModalProps> = ({ hud, onCraft, onClose }) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-3 sm:p-4">
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#f5e6cc]/20 rounded-2xl p-4 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <div className="flex items-center gap-2.5">
            <Hammer className="w-5 h-5 text-[#f5b841]" />
            <h2 className="text-lg sm:text-xl font-display font-bold text-[#fff6e5]">
              Explorer Crafting Bench
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crafting bench"
            className="p-1.5 rounded-lg text-[#b7aa97] hover:text-white hover:bg-[#26201a] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-[#c2b5a2] mb-4">
          Upgrade your tools for faster harvesting and stronger strikes, or brew an Island Feast.
        </p>

        <div className="space-y-2.5">
          {CRAFT_RECIPES.map((r) => {
            const owned =
              (r.id === 'tool_iron' && hud.gear.toolTier >= 2) ||
              (r.id === 'tool_rune' && hud.gear.toolTier >= 3) ||
              (r.id === 'lantern' && hud.gear.hasLantern) ||
              (r.id === 'backpack' && hud.gear.hasBackpack);
            const locked = r.requires === 'tool_iron' && hud.gear.toolTier < 2;
            const affordable = canAfford(hud.inventory, r.cost);

            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 sm:gap-4 p-3 sm:p-3.5 rounded-xl bg-[#1e1a16] border border-[#f5e6cc]/10"
              >
                <div className="min-w-0">
                  <div className="text-sm font-display font-bold text-[#fff5e4]">
                    {r.name}
                  </div>
                  <div className="text-xs text-[#bfb29f] mt-0.5">{r.description}</div>
                  <div className="text-[11px] font-mono-num text-[#f5b841] mt-1">
                    {formatCostFull(r.cost)}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={owned || locked || !affordable}
                  onClick={() => onCraft(r.id)}
                  className={`px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    owned
                      ? 'bg-[#1d3126] text-[#6ee7b7] cursor-default'
                      : locked
                        ? 'bg-[#25201c] text-[#787065] cursor-not-allowed'
                        : affordable
                          ? 'bg-[#f5b841] hover:bg-[#fbca5c] text-[#171109]'
                          : 'bg-[#28221d] text-[#8d8274] cursor-not-allowed'
                  }`}
                >
                  {owned ? 'Equipped' : locked ? 'Need Iron Tier' : 'Craft'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface MapModalProps {
  engine: SurvivalGameEngine | null;
  hud: HudSnapshot;
  onClose: () => void;
}

export const MapModal: React.FC<MapModalProps> = ({ engine, hud, onClose }) => {
  const [mapSize, setMapSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 230 : 340
  );

  useEffect(() => {
    const updateSize = () => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      if (vw < 640 || vh < 520) {
        setMapSize(Math.max(190, Math.min(240, Math.floor(Math.min(vw - 64, vh - 160)))));
      } else {
        setMapSize(340);
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#f5e6cc]/20 rounded-2xl p-4 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#f5b841]" />
            <h2 className="text-lg sm:text-xl font-display font-bold text-[#fff6e5]">
              Island Chart &amp; Discoveries
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close island map"
            className="p-1.5 rounded-lg text-[#b7aa97] hover:text-white hover:bg-[#26201a] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[350px_1fr] gap-5 sm:gap-6 items-start">
          <div className="flex justify-center">
            <Minimap engine={engine} hud={hud} size={mapSize} />
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-display font-bold text-[#f5b841] mb-2">
                Island Mastery Goals
              </h3>
              <div className="space-y-1.5 text-xs text-[#ddd2c0]">
                <div className="flex items-center justify-between py-1 border-b border-[#f5e6cc]/10">
                  <span>Ancient Island Relics</span>
                  <span className="font-mono-num font-bold text-[#7dd3fc]">
                    {hud.inventory.relics} / 3
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-[#f5e6cc]/10">
                  <span>Sun Beacon Built</span>
                  <span className="font-mono-num font-bold text-[#f5b841]">
                    {hud.beaconLevel > 0 ? `Lv ${hud.beaconLevel} / 3` : 'Not Built'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-[#f5e6cc]/10">
                  <span>Hidden Treasures Opened</span>
                  <span className="font-mono-num font-bold text-[#fde047]">
                    {hud.chestsOpened} / {hud.chestsTotal}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span>Highest Cabin Tier</span>
                  <span className="font-mono-num font-bold text-[#4ade80]">
                    {hud.highestHouseLevel > 0 ? `Lv ${hud.highestHouseLevel}` : 'None'}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-display font-bold text-[#f5efe6] mb-2">
                Mysterious Locations ({hud.discoveredLandmarks.length}/{LANDMARKS.length})
              </h3>
              <div className="space-y-2">
                {LANDMARKS.map((lm) => {
                  const found = hud.discoveredLandmarks.includes(lm.id);
                  return (
                    <div
                      key={lm.id}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <div>
                        <div
                          className="font-semibold"
                          style={{ color: found ? lm.accentColor : '#7c7469' }}
                        >
                          {found ? lm.name : 'Undiscovered Landmark'}
                        </div>
                        <div className="text-[11px] text-[#afa391]">
                          {found ? lm.subtitle : 'Explore the island to chart this site'}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-num text-[#9f9484] shrink-0">
                        {found ? 'Charted' : '???'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onExitTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onRestart,
  onExitTitle,
}) => {
  const [copied, setCopied] = useState(false);

  const copyInvite = () => {
    if (!hud.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${hud.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-3 sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#f5e6cc]/20 rounded-2xl p-5 sm:p-6 shadow-2xl">
        <h2 className="text-xl sm:text-2xl font-display font-bold text-[#fff6e5] mb-1">
          {hud.mode === 'multiplayer' ? 'Island Menu' : 'Game Paused'}
        </h2>
        <p className="text-xs text-[#bfb29f] mb-4 sm:mb-5">
          Day {hud.dayNumber} · {hud.currentBiome} · Score{' '}
          <span className="font-mono-num text-[#f5b841]">{hud.score}</span>
        </p>

        {hud.mode === 'multiplayer' && hud.roomCode && (
          <div className="mb-4 sm:mb-5 p-3.5 rounded-xl bg-[#111c24] border border-[#38bdf8]/30">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#7dd3fc]">
                <Users className="w-4 h-4" />
                <span>Multiplayer Room: {hud.roomCode}</span>
              </div>
              <button
                type="button"
                onClick={copyInvite}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1e3444] hover:bg-[#27465b] text-xs font-semibold text-[#e0f2fe] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied Link' : 'Copy Invite'}</span>
              </button>
            </div>
            <div className="text-[11px] text-[#9fb5c4]">
              Active Survivors ({hud.onlinePlayers.length}):{' '}
              {hud.onlinePlayers.map((p) => p.name).join(', ')}
            </div>
          </div>
        )}

        <div className="mb-4 sm:mb-5 text-xs text-[#c7baa6] space-y-1.5 border-y border-[#f5e6cc]/10 py-3">
          <div className="flex justify-between gap-2">
            <span>Move &amp; Dash</span>
            <span className="font-mono-num text-[#f5efe6] text-right">Joystick / WASD + Shift</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Gather &amp; Attack</span>
            <span className="font-mono-num text-[#f5efe6] text-right">Action Btn / Click / Space</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Open Chest / Harvest / Repair</span>
            <span className="font-mono-num text-[#f5efe6] text-right">Use Btn / E</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Rest in Cabin / Sit by Bonfire</span>
            <span className="font-mono-num text-[#f5efe6] text-right">Sit/Rest Btn / R</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Build &amp; Place Structure</span>
            <span className="font-mono-num text-[#f5efe6] text-right">Dock + Place / 1-6</span>
          </div>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] text-[#171109] font-display font-bold text-sm transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Resume Adventure</span>
          </button>

          {hud.mode === 'solo' && (
            <button
              type="button"
              onClick={onRestart}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#241f1a] hover:bg-[#312a23] text-[#f5efe6] text-sm font-semibold border border-[#f5e6cc]/14 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Start Fresh Island</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExitTitle}
            className="w-full py-2.5 px-4 rounded-lg bg-transparent hover:bg-[#241f1a] text-[#bfb29f] hover:text-[#fff5e4] text-sm font-semibold transition-colors cursor-pointer"
          >
            Return to Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};

interface VictoryModalProps {
  hud: HudSnapshot;
  onContinueEndless: () => void;
  onPlayAgain: () => void;
  onRematch: () => void;
  onExitTitle: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  hud,
  onContinueEndless,
  onPlayAgain,
  onRematch,
  onExitTitle,
}) => {
  const isBattleRoyale = hud.mode === 'multiplayer' && hud.match?.phase === 'ended';
  const iWon = isBattleRoyale && hud.match?.winnerId === hud.localPlayerId;

  if (isBattleRoyale && hud.match) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-4">
        <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#f5b841]/55 rounded-2xl p-5 sm:p-6 text-center shadow-2xl">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#2d2312] border border-[#f5b841]/50 flex items-center justify-center mb-3">
            <Crown className="w-8 h-8 text-[#f5b841]" />
          </div>
          <h2 className="text-2xl font-display font-bold text-[#fff6e5] mb-1">
            {iWon ? 'VICTORY ROYALE!' : 'MATCH COMPLETE'}
          </h2>
          <p className="text-xs sm:text-sm text-[#e7d7bf] mb-4">
            <span
              className="font-display font-bold"
              style={{ color: hud.match.winnerColor ?? '#f5b841' }}
            >
              {hud.match.winnerName ?? 'Survivor'}
            </span>{' '}
            is the Last Survivor Standing
            {hud.match.winnerKills !== undefined
              ? ` (${hud.match.winnerKills} Kill${hud.match.winnerKills === 1 ? '' : 's'})`
              : ''}
            !
          </p>

          {hud.match.leaderboard && hud.match.leaderboard.length > 0 && (
            <div className="mb-5 rounded-xl bg-[#1c1814] border border-[#f5e6cc]/12 p-3 text-left space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#b7aa97] mb-1">
                Final Arena Standings
              </div>
              {hud.match.leaderboard.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                    entry.placement === 1
                      ? 'bg-[#2a2112] border border-[#f5b841]/35 text-[#fff6e5]'
                      : 'bg-[#15120f] text-[#d5c8b5]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-num font-bold w-5 text-[#f5b841]">
                      #{entry.placement}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: entry.color }}
                    />
                    <span className="font-semibold truncate">
                      {entry.name}
                      {entry.id === hud.localPlayerId ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="font-mono-num font-bold text-[#fda4af] shrink-0">
                    {entry.kills} Kills
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <button
              type="button"
              onClick={onRematch}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] text-[#171109] font-display font-bold text-sm transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Play Next Battle Royale Round</span>
            </button>
            <button
              type="button"
              onClick={onExitTitle}
              className="w-full py-2.5 px-4 rounded-lg bg-[#241f1a] hover:bg-[#312a23] text-[#f5efe6] text-sm font-semibold border border-[#f5e6cc]/14 transition-colors cursor-pointer"
            >
              Return to Title Screen
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-3 sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#f5b841]/45 rounded-2xl p-5 sm:p-6 text-center shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-xl bg-[#2d2312] border border-[#f5b841]/40 flex items-center justify-center mb-3">
          <Crown className="w-6 h-6 text-[#f5b841]" />
        </div>
        <h2 className="text-2xl font-display font-bold text-[#fff6e5] mb-1">
          Island Mastered!
        </h2>
        <p className="text-xs text-[#cfc2ae] mb-5">
          Your Sun Beacon blazes across the horizon. You conquered the wilds of Tidebreak in{' '}
          <span className="font-mono-num text-[#f5b841]">Day {hud.dayNumber}</span>.
        </p>

        <div className="grid grid-cols-2 gap-2.5 mb-5 text-left">
          <div className="p-3 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Total Score</div>
            <div className="text-lg font-mono-num font-bold text-[#f5b841]">{hud.score}</div>
          </div>
          <div className="p-3 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Treasures Opened</div>
            <div className="text-lg font-mono-num font-bold text-[#fde047]">
              {hud.chestsOpened}/{hud.chestsTotal}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Structures Built</div>
            <div className="text-lg font-mono-num font-bold text-[#4ade80]">
              {hud.stats.structuresBuilt}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Foes Defeated</div>
            <div className="text-lg font-mono-num font-bold text-[#38bdf8]">
              {hud.stats.enemiesDefeated}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onContinueEndless}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] text-[#171109] font-display font-bold text-sm transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Keep Exploring Island</span>
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="w-full py-2.5 px-4 rounded-lg bg-[#241f1a] hover:bg-[#312a23] text-[#f5efe6] text-sm font-semibold border border-[#f5e6cc]/14 transition-colors cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onExitTitle}
            className="w-full py-2 px-4 rounded-lg text-[#afa391] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Return to Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  hud: HudSnapshot;
  onRespawn: () => void;
  onPlayAgain: () => void;
  onExitTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  hud,
  onRespawn,
  onPlayAgain,
  onExitTitle,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#161310] border border-[#fb7185]/40 rounded-2xl p-5 sm:p-6 text-center shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-xl bg-[#2f161b] border border-[#fb7185]/35 flex items-center justify-center mb-3">
          <Skull className="w-6 h-6 text-[#fb7185]" />
        </div>
        <h2 className="text-2xl font-display font-bold text-[#fff6e5] mb-1">
          Knocked Out!
        </h2>
        <p className="text-xs text-[#cfc2ae] mb-5">
          The island claimed you on Day {hud.dayNumber}. Respawn at your camp with all your
          structures intact, or begin a fresh voyage.
        </p>

        <div className="grid grid-cols-3 gap-2 mb-5">
          <div className="p-2.5 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Score</div>
            <div className="text-base font-mono-num font-bold text-[#f5b841]">{hud.score}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Sites</div>
            <div className="text-base font-mono-num font-bold text-[#38bdf8]">
              {hud.discoveredLandmarks.length}/5
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#1e1a16]">
            <div className="text-[11px] text-[#afa391]">Relics</div>
            <div className="text-base font-mono-num font-bold text-[#4ade80]">
              {hud.inventory.relics}/3
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onRespawn}
            className="w-full py-2.5 px-4 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] text-[#171109] font-display font-bold text-sm transition-colors cursor-pointer"
          >
            Respawn at Camp
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="w-full py-2.5 px-4 rounded-lg bg-[#241f1a] hover:bg-[#312a23] text-[#f5efe6] text-sm font-semibold border border-[#f5e6cc]/14 transition-colors cursor-pointer"
          >
            Play Again (New Island)
          </button>
          <button
            type="button"
            onClick={onExitTitle}
            className="w-full py-2 px-4 rounded-lg text-[#afa391] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Return to Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};
