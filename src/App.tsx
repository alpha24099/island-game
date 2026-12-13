import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearSoloSave,
  hasSoloSave,
  HudSnapshot,
  SurvivalGameEngine,
  ToastNotice,
} from './game/engine.ts';
import { soundEngine } from './game/audio.ts';
import {
  completeRedirectSignIn,
  getFirebaseAuthDomainInfo,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signOutUser,
  subscribeAuth,
} from './game/firebase.ts';
import { AvatarStyle, CraftItemRecipe, StoryDialogueCard, StructureKind } from './shared/types.ts';
import { TitleScreen } from './components/TitleScreen.tsx';
import { GameHud } from './components/GameHud.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import {
  CraftModal,
  GameOverModal,
  MapModal,
  PauseModal,
  StoryDialogueModal,
  VictoryModal,
} from './components/Overlays.tsx';

type ScreenState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'GAME_OVER';
type ActiveDrawer = 'none' | 'craft' | 'map';

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

function getFullscreenElement(): Element | null {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

async function enterFullscreenSafe(): Promise<void> {
  try {
    if (getFullscreenElement()) return;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    // Fullscreen can be blocked by iframe policy or browser settings; fail silently
  }
}

async function exitFullscreenSafe(): Promise<void> {
  try {
    if (!getFullscreenElement()) return;
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
    if (doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SurvivalGameEngine | null>(null);

  const [screen, setScreen] = useState<ScreenState>('TITLE_MENU');
  const [drawer, setDrawer] = useState<ActiveDrawer>('none');
  const [storyCard, setStoryCard] = useState<StoryDialogueCard | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [muted, setMuted] = useState(false);
  const [savedExists, setSavedExists] = useState(() => hasSoloSave());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getFullscreenElement()));
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => detectTouchDevice());
  const [authReady, setAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [authDomainInfo] = useState(() => getFirebaseAuthDomainInfo());

  useEffect(() => {
    void completeRedirectSignIn();
    // Ensure slow or blocked mobile networks never leave authReady stuck false
    const fallbackTimer = window.setTimeout(() => setAuthReady(true), 2500);
    const unsub = subscribeAuth((user) => {
      window.clearTimeout(fallbackTimer);
      setCloudUser(user);
      setAuthReady(true);
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  const [initialRoomCode] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').trim().toUpperCase().slice(0, 6);
    } catch {
      return '';
    }
  });

  // Track screen and drawer in refs so engine & popstate listeners always see latest state
  const screenRef = useRef(screen);
  const drawerRef = useRef(drawer);
  const storyCardRef = useRef(storyCard);
  const modeRef = useRef<'solo' | 'multiplayer'>('solo');
  const backGuardPushedRef = useRef(false);
  screenRef.current = screen;
  drawerRef.current = drawer;
  storyCardRef.current = storyCard;
  if (hud) modeRef.current = hud.mode;

  const pushToast = useCallback((toast: ToastNotice) => {
    setToasts((prev) => [...prev.slice(-2), toast]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== toast.id));
    }, 4200);
  }, []);

  // Sync fullscreen state & force canvas resize whenever fullscreen toggles
  useEffect(() => {
    const syncFs = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
      window.setTimeout(() => engineRef.current?.handleResize(), 60);
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs as EventListener);
    };
  }, []);

  // Push history guard when entering gameplay so Android Back button pauses/closes menus instead of exiting the app
  useEffect(() => {
    if (screen !== 'TITLE_MENU' && !backGuardPushedRef.current) {
      try {
        window.history.pushState({ tidebreakGuard: true }, '');
        backGuardPushedRef.current = true;
      } catch {
        // ignore if restricted
      }
    } else if (screen === 'TITLE_MENU') {
      backGuardPushedRef.current = false;
    }
  }, [screen]);

  // Intercept Android hardware/gesture Back press while in-game
  useEffect(() => {
    const handlePopState = () => {
      if (screenRef.current === 'TITLE_MENU') return;

      // Immediately re-arm history guard so subsequent Back presses also stay inside the game
      try {
        window.history.pushState({ tidebreakGuard: true }, '');
        backGuardPushedRef.current = true;
      } catch {
        // ignore
      }

      // 0. Close Story Dialogue card first
      if (storyCardRef.current) {
        setStoryCard(null);
        if (modeRef.current === 'solo' && screenRef.current === 'PLAYING') {
          engineRef.current?.setPaused(false);
        }
        return;
      }

      // 1. Close Craft / Map drawer first
      if (drawerRef.current !== 'none') {
        setDrawer('none');
        if (modeRef.current === 'solo') engineRef.current?.setPaused(false);
        return;
      }

      // 2. Cancel active Build Mode if placing a structure
      if (engineRef.current?.hasActiveBuildMode()) {
        engineRef.current.cancelBuildMode();
        return;
      }

      // 3. Toggle Pause menu smoothly
      if (screenRef.current === 'PLAYING') {
        setScreen('PAUSED');
        if (modeRef.current === 'solo') engineRef.current?.setPaused(true);
      } else if (screenRef.current === 'PAUSED') {
        setScreen('PLAYING');
        engineRef.current?.setPaused(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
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
        if (
          screenRef.current === 'VICTORY' &&
          snapshot.mode === 'multiplayer' &&
          snapshot.match &&
          snapshot.match.phase !== 'ended'
        ) {
          setDrawer('none');
          setScreen('PLAYING');
        }
      },
      onToast: pushToast,
      onStoryCard: (card) => {
        setDrawer('none');
        setStoryCard(card);
        if (modeRef.current === 'solo') {
          engineRef.current?.setPaused(true);
        }
      },
      onVictory: () => {
        setDrawer('none');
        setStoryCard(null);
        setScreen('VICTORY');
        if (modeRef.current === 'solo') {
          engineRef.current?.setPaused(true);
        }
      },
      onGameOver: () => {
        setDrawer('none');
        setStoryCard(null);
        setScreen('GAME_OVER');
      },
      onTogglePause: () => {
        if (screenRef.current === 'TITLE_MENU') return;
        if (storyCardRef.current) {
          setStoryCard(null);
          if (modeRef.current === 'solo') engineRef.current?.setPaused(false);
          return;
        }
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

  const handleToggleFullscreen = useCallback(() => {
    if (getFullscreenElement()) {
      void exitFullscreenSafe();
    } else {
      void enterFullscreenSafe();
    }
  }, []);

  const handleToggleTouchControls = useCallback(() => {
    setShowTouchControls((prev) => !prev);
  }, []);

  const handleStartSolo = useCallback(
    async (name: string, color: string, continueSaved: boolean, avatarStyle: AvatarStyle) => {
      soundEngine.unlock();
      if (detectTouchDevice()) {
        void enterFullscreenSafe();
      }
      if (!continueSaved) {
        clearSoloSave();
      }
      setDrawer('none');
      setStoryCard(null);
      setScreen('PLAYING');
      await engineRef.current?.startSolo(name, color, continueSaved, avatarStyle);
      engineRef.current?.handleResize();
      setSavedExists(hasSoloSave());
    },
    []
  );

  const handleCloudSignIn = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const user = await signInWithGoogle();
      setCloudUser(user);
      return user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domain "${authDomainInfo.hostname}" is not authorized in Firebase yet. Add it under Authentication > Settings > Authorized domains, or tap Direct Server PvP below.`
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError(
          'Mobile data could not reach Google Sign-In. Tap Direct Server PvP below (no Google sign-in needed) or switch Android Private DNS to dns.google.'
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError(
          'Sign-in popup closed. Try Redirect Sign-In or Direct Server PvP below.'
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup blocked by browser. Tap Redirect Sign-In or Direct Server PvP below.');
      } else {
        setAuthError(
          `Google Sign-In failed (${code || 'network/invalid action'}). Try Redirect Sign-In or Direct Server PvP below.`
        );
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, [authDomainInfo.hostname]);

  const handleCloudSignInRedirect = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setAuthError(`Redirect sign-in failed (${code || 'network error'}). Try Direct Server PvP below.`);
      setSigningIn(false);
    }
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOutUser();
      setCloudUser(null);
    } catch {
      // ignore
    }
  }, []);

  const handleStartMultiplayer = useCallback(
    async (name: string, color: string, roomCode?: string, avatarStyle?: AvatarStyle) => {
      soundEngine.unlock();
      setAuthError(null);
      if (!cloudUser) {
        // IMPORTANT: Do NOT call enterFullscreenSafe() before signInWithPopup on Android,
        // otherwise mobile browsers break the popup opener & show "The requested action is invalid".
        const signedIn = await handleCloudSignIn();
        if (!signedIn) return;
      }
      if (detectTouchDevice()) {
        void enterFullscreenSafe();
      }
      setDrawer('none');
      setStoryCard(null);
      engineRef.current?.startMultiplayer(name, color, roomCode, avatarStyle, false);
    },
    [cloudUser, handleCloudSignIn]
  );

  const handleStartDirectMultiplayer = useCallback(
    (name: string, color: string, roomCode?: string, avatarStyle?: AvatarStyle) => {
      soundEngine.unlock();
      setAuthError(null);
      if (detectTouchDevice()) {
        void enterFullscreenSafe();
      }
      setDrawer('none');
      setStoryCard(null);
      engineRef.current?.startMultiplayer(name, color, roomCode, avatarStyle, true);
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
    const style = hud?.avatarStyle || 'heroine';
    clearSoloSave();
    setDrawer('none');
    setStoryCard(null);
    setScreen('PLAYING');
    await engineRef.current?.startSolo(name, color, false, style);
  }, [hud?.playerName, hud?.playerColor, hud?.avatarStyle]);

  const handleSailToIsland = useCallback(async (islandIndex: number) => {
    setDrawer('none');
    setStoryCard(null);
    setScreen('PLAYING');
    engineRef.current?.setPaused(false);
    await engineRef.current?.sailToIsland(islandIndex);
  }, []);

  const handleGiftCompanion = useCallback(() => {
    engineRef.current?.giftCompanion();
  }, []);

  const handleDismissStory = useCallback(() => {
    setStoryCard(null);
    if (screenRef.current === 'PLAYING' && modeRef.current === 'solo') {
      engineRef.current?.setPaused(false);
    }
  }, []);

  const handleExitTitle = useCallback(() => {
    engineRef.current?.leaveSession();
    setDrawer('none');
    setStoryCard(null);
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

  const handlePlaceBuild = useCallback(() => {
    engineRef.current?.placeStructureNow();
  }, []);

  const handleCraft = useCallback((id: CraftItemRecipe['id']) => {
    engineRef.current?.craftItem(id);
  }, []);

  const handleEatFood = useCallback(() => {
    engineRef.current?.eatFood();
  }, []);

  const handleInteract = useCallback(() => {
    engineRef.current?.interactNearby();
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

  const handleStartMatch = useCallback(() => {
    engineRef.current?.requestStartMatch();
  }, []);

  const handleCycleSpectate = useCallback(() => {
    engineRef.current?.cycleSpectateTarget();
  }, []);

  const handleRematch = useCallback(() => {
    engineRef.current?.requestRematch();
    setDrawer('none');
    setScreen('PLAYING');
  }, []);

  const handleTouchMove = useCallback((dx: number, dy: number) => {
    engineRef.current?.setTouchMove(dx, dy);
  }, []);

  const handleTouchAttackHeld = useCallback((held: boolean) => {
    engineRef.current?.setTouchAttackHeld(held);
  }, []);

  const handleTouchDash = useCallback(() => {
    engineRef.current?.triggerTouchDash();
  }, []);

  const handleContinueEndless = useCallback(() => {
    setScreen('PLAYING');
    engineRef.current?.continueEndlessAfterVictory();
  }, []);

  const handleRespawn = useCallback(() => {
    setScreen('PLAYING');
    engineRef.current?.respawnAtBase();
  }, []);

  const hasModalOpen =
    screen !== 'PLAYING' || drawer !== 'none' || Boolean(storyCard);

  return (
    <ErrorBoundary>
      <div className="fixed inset-0 w-full h-[100dvh] overflow-hidden bg-[#0b1920]">
        {/* Isolated 60fps Game Canvas Container */}
        <canvas
          ref={canvasRef}
          className={`block w-full h-full touch-none-game ${
            screen === 'TITLE_MENU' ? 'hidden' : 'block'
          }`}
        />

        {/* Title Screen */}
        {screen === 'TITLE_MENU' && (
          <TitleScreen
            hasSavedSolo={savedExists}
            initialRoomCode={initialRoomCode}
            connectionStatus={hud?.connectionStatus ?? 'offline'}
            connectionError={authError ?? hud?.connectionError ?? null}
            authReady={authReady}
            cloudUserName={cloudUser?.displayName ?? null}
            isSignedIn={Boolean(cloudUser)}
            signingIn={signingIn}
            currentHostname={authDomainInfo.hostname}
            isLikelyAuthorizedDomain={authDomainInfo.isLikelyAuthorized}
            authSettingsUrl={authDomainInfo.authSettingsUrl}
            muted={muted}
            isFullscreen={isFullscreen}
            onToggleMute={handleToggleMute}
            onToggleFullscreen={handleToggleFullscreen}
            onCloudSignIn={() => void handleCloudSignIn()}
            onCloudSignInRedirect={() => void handleCloudSignInRedirect()}
            onCloudSignOut={() => void handleCloudSignOut()}
            onStartSolo={handleStartSolo}
            onStartMultiplayer={(n, c, r, s) => void handleStartMultiplayer(n, c, r, s)}
            onStartDirectMultiplayer={handleStartDirectMultiplayer}
          />
        )}

      {/* Active Play HUD */}
      {screen !== 'TITLE_MENU' && hud && (
        <GameHud
          engine={engineRef.current}
          hud={hud}
          toasts={toasts}
          muted={muted}
          isFullscreen={isFullscreen}
          showTouchControls={showTouchControls}
          hasModalOpen={hasModalOpen}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
          onToggleTouchControls={handleToggleTouchControls}
          onOpenPause={handleOpenPause}
          onOpenMap={() => handleOpenDrawer(drawer === 'map' ? 'none' : 'map')}
          onOpenCraft={() => handleOpenDrawer(drawer === 'craft' ? 'none' : 'craft')}
          onSelectBuild={handleSelectBuild}
          onPlaceBuild={handlePlaceBuild}
          onEatFood={handleEatFood}
          onInteract={handleInteract}
          onUpgradeNearby={handleUpgradeNearby}
          onRepairNearby={handleRepairNearby}
          onToggleRestOrSit={handleToggleRestOrSit}
          onRoastFood={handleRoastFood}
          onSleepUntilDawn={handleSleepUntilDawn}
          onQuickPing={handleQuickPing}
          onGiftCompanion={handleGiftCompanion}
          onStartMatch={handleStartMatch}
          onCycleSpectate={handleCycleSpectate}
          onTouchMove={handleTouchMove}
          onTouchAttackHeld={handleTouchAttackHeld}
          onTouchDash={handleTouchDash}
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

      {/* Full Island Map & 4-Island Voyage Modal */}
      {screen === 'PLAYING' && drawer === 'map' && hud && (
        <MapModal
          engine={engineRef.current}
          hud={hud}
          onSailToIsland={(idx) => void handleSailToIsland(idx)}
          onClose={() => handleOpenDrawer('none')}
        />
      )}

      {/* Story Chapter / Companion / Queen Zara Dialogue Modal */}
      {storyCard && (
        <StoryDialogueModal
          card={storyCard}
          avatarStyle={hud?.avatarStyle}
          onDismiss={handleDismissStory}
          onSailToIsland={(idx) => void handleSailToIsland(idx)}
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
          onSailToIsland={(idx) => void handleSailToIsland(idx)}
          onContinueEndless={handleContinueEndless}
          onPlayAgain={handleRestartSolo}
          onRematch={handleRematch}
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
    </ErrorBoundary>
  );
}
