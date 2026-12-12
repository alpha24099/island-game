import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearSoloSave,
  hasSoloSave,
  HudSnapshot,
  SurvivalGameEngine,
  ToastNotice,
} from './game/engine.ts';
import { soundEngine } from './game/audio.ts';
import { CraftItemRecipe, StructureKind } from './shared/types.ts';
import { TitleScreen } from './components/TitleScreen.tsx';
import { GameHud } from './components/GameHud.tsx';
import {
  CraftModal,
  GameOverModal,
  MapModal,
  PauseModal,
  VictoryModal,
} from './components/Overlays.tsx';

type ScreenState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'GAME_OVER';
type ActiveDrawer = 'none' | 'craft' | 'map';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SurvivalGameEngine | null>(null);

  const [screen, setScreen] = useState<ScreenState>('TITLE_MENU');
  const [drawer, setDrawer] = useState<ActiveDrawer>('none');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [muted, setMuted] = useState(false);
  const [savedExists, setSavedExists] = useState(() => hasSoloSave());

  const [initialRoomCode] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').trim().toUpperCase().slice(0, 6);
    } catch {
      return '';
    }
  });

  // Track screen and drawer in refs so engine keyboard callbacks always see latest state
  const screenRef = useRef(screen);
  const drawerRef = useRef(drawer);
  const modeRef = useRef<'solo' | 'multiplayer'>('solo');
  screenRef.current = screen;
  drawerRef.current = drawer;
  if (hud) modeRef.current = hud.mode;

  const pushToast = useCallback((toast: ToastNotice) => {
    setToasts((prev) => [...prev.slice(-2), toast]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== toast.id));
    }, 4200);
  }, []);

  // Mount isolated 60fps canvas engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new SurvivalGameEngine(canvas, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
        if (
          snapshot.mode === 'multiplayer' &&
          snapshot.connectionStatus === 'connected' &&
          screenRef.current === 'TITLE_MENU'
        ) {
          setScreen('PLAYING');
        }
      },
      onToast: pushToast,
      onVictory: () => {
        setDrawer('none');
        setScreen('VICTORY');
        if (modeRef.current === 'solo') {
          engineRef.current?.setPaused(true);
        }
      },
      onGameOver: () => {
        setDrawer('none');
        setScreen('GAME_OVER');
      },
      onTogglePause: () => {
        if (screenRef.current === 'TITLE_MENU') return;
        if (drawerRef.current !== 'none') {
          setDrawer('none');
          if (modeRef.current === 'solo') engineRef.current?.setPaused(false);
          return;
        }
        if (screenRef.current === 'PLAYING') {
          setScreen('PAUSED');
          if (modeRef.current === 'solo') engineRef.current?.setPaused(true);
        } else if (screenRef.current === 'PAUSED') {
          setScreen('PLAYING');
          engineRef.current?.setPaused(false);
        }
      },
      onToggleMap: () => {
        if (screenRef.current !== 'PLAYING') return;
        setDrawer((prev) => {
          const next = prev === 'map' ? 'none' : 'map';
          if (modeRef.current === 'solo') {
            engineRef.current?.setPaused(next !== 'none');
          }
          return next;
        });
      },
      onToggleCraft: () => {
        if (screenRef.current !== 'PLAYING') return;
        setDrawer((prev) => {
          const next = prev === 'craft' ? 'none' : 'craft';
          if (modeRef.current === 'solo') {
            engineRef.current?.setPaused(next !== 'none');
          }
          return next;
        });
      },
    });

    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [pushToast]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleStartSolo = useCallback(
    async (name: string, color: string, continueSaved: boolean) => {
      soundEngine.unlock();
      if (!continueSaved) {
        clearSoloSave();
      }
      setDrawer('none');
      setScreen('PLAYING');
      await engineRef.current?.startSolo(name, color, continueSaved);
      setSavedExists(hasSoloSave());
    },
    []
  );

  const handleStartMultiplayer = useCallback(
    (name: string, color: string, roomCode?: string) => {
      soundEngine.unlock();
      setDrawer('none');
      engineRef.current?.startMultiplayer(name, color, roomCode);
    },
    []
  );

  const handleResume = useCallback(() => {
    setDrawer('none');
    setScreen('PLAYING');
    engineRef.current?.setPaused(false);
  }, []);

  const handleOpenPause = useCallback(() => {
    setDrawer('none');
    setScreen('PAUSED');
    if (hud?.mode === 'solo') {
      engineRef.current?.setPaused(true);
    }
  }, [hud?.mode]);

  const handleOpenDrawer = useCallback(
    (next: ActiveDrawer) => {
      setDrawer(next);
      if (hud?.mode === 'solo') {
        engineRef.current?.setPaused(next !== 'none');
      }
    },
    [hud?.mode]
  );

  const handleRestartSolo = useCallback(async () => {
    const name = hud?.playerName || 'Castaway';
    const color = hud?.playerColor || '#f59e0b';
    clearSoloSave();
    setDrawer('none');
    setScreen('PLAYING');
    await engineRef.current?.startSolo(name, color, false);
  }, [hud?.playerName, hud?.playerColor]);

  const handleExitTitle = useCallback(() => {
    engineRef.current?.leaveSession();
    setDrawer('none');
    setScreen('TITLE_MENU');
    setSavedExists(hasSoloSave());
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleSelectBuild = useCallback((kind: StructureKind | null) => {
    setDrawer('none');
    engineRef.current?.setPaused(false);
    engineRef.current?.selectBuildKind(kind);
  }, []);

  const handleCraft = useCallback((id: CraftItemRecipe['id']) => {
    engineRef.current?.craftItem(id);
  }, []);

  const handleEatFood = useCallback(() => {
    engineRef.current?.eatFood();
  }, []);

  const handleUpgradeNearby = useCallback(() => {
    engineRef.current?.upgradeNearbyStructure();
  }, []);

  const handleRepairNearby = useCallback(() => {
    engineRef.current?.repairNearbyStructure();
  }, []);

  const handleToggleRestOrSit = useCallback(() => {
    engineRef.current?.toggleRestOrSit();
  }, []);

  const handleRoastFood = useCallback(() => {
    engineRef.current?.roastFoodAtBonfire();
  }, []);

  const handleSleepUntilDawn = useCallback(() => {
    engineRef.current?.sleepUntilDawn();
  }, []);

  const handleQuickPing = useCallback((text: string) => {
    engineRef.current?.sendQuickPing(text);
  }, []);

  const handleContinueEndless = useCallback(() => {
    setScreen('PLAYING');
    engineRef.current?.continueEndlessAfterVictory();
  }, []);

  const handleRespawn = useCallback(() => {
    setScreen('PLAYING');
    engineRef.current?.respawnAtBase();
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b1920]">
      {/* Isolated 60fps Game Canvas Container */}
      <canvas
        ref={canvasRef}
        className={`block w-full h-full ${
          screen === 'TITLE_MENU' ? 'hidden' : 'block'
        }`}
      />

      {/* Title Screen */}
      {screen === 'TITLE_MENU' && (
        <TitleScreen
          hasSavedSolo={savedExists}
          initialRoomCode={initialRoomCode}
          connectionStatus={hud?.connectionStatus ?? 'offline'}
          connectionError={hud?.connectionError ?? null}
          muted={muted}
          onToggleMute={handleToggleMute}
          onStartSolo={handleStartSolo}
          onStartMultiplayer={handleStartMultiplayer}
        />
      )}

      {/* Active Play HUD */}
      {screen !== 'TITLE_MENU' && hud && (
        <GameHud
          engine={engineRef.current}
          hud={hud}
          toasts={toasts}
          muted={muted}
          onToggleMute={handleToggleMute}
          onOpenPause={handleOpenPause}
          onOpenMap={() => handleOpenDrawer(drawer === 'map' ? 'none' : 'map')}
          onOpenCraft={() => handleOpenDrawer(drawer === 'craft' ? 'none' : 'craft')}
          onSelectBuild={handleSelectBuild}
          onEatFood={handleEatFood}
          onUpgradeNearby={handleUpgradeNearby}
          onRepairNearby={handleRepairNearby}
          onToggleRestOrSit={handleToggleRestOrSit}
          onRoastFood={handleRoastFood}
          onSleepUntilDawn={handleSleepUntilDawn}
          onQuickPing={handleQuickPing}
        />
      )}

      {/* Craft Modal */}
      {screen === 'PLAYING' && drawer === 'craft' && hud && (
        <CraftModal
          hud={hud}
          onCraft={handleCraft}
          onClose={() => handleOpenDrawer('none')}
        />
      )}

      {/* Full Island Map Modal */}
      {screen === 'PLAYING' && drawer === 'map' && hud && (
        <MapModal
          engine={engineRef.current}
          hud={hud}
          onClose={() => handleOpenDrawer('none')}
        />
      )}

      {/* Pause Modal */}
      {screen === 'PAUSED' && hud && (
        <PauseModal
          hud={hud}
          onResume={handleResume}
          onRestart={handleRestartSolo}
          onExitTitle={handleExitTitle}
        />
      )}

      {/* Victory Modal */}
      {screen === 'VICTORY' && hud && (
        <VictoryModal
          hud={hud}
          onContinueEndless={handleContinueEndless}
          onPlayAgain={handleRestartSolo}
          onExitTitle={handleExitTitle}
        />
      )}

      {/* Game Over / Knocked Out Modal */}
      {screen === 'GAME_OVER' && hud && (
        <GameOverModal
          hud={hud}
          onRespawn={handleRespawn}
          onPlayAgain={handleRestartSolo}
          onExitTitle={handleExitTitle}
        />
      )}
    </div>
  );
}
