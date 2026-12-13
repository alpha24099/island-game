import React, { useEffect, useState } from 'react';
import {
  Compass,
  Crown,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AVATAR_STYLES, AvatarStyle, SURVIVOR_COLORS } from '../shared/types.ts';
import { CHARACTER_PORTRAITS } from '../game/portraits.ts';

interface TitleScreenProps {
  hasSavedSolo: boolean;
  initialRoomCode: string;
  connectionStatus: 'offline' | 'connecting' | 'connected' | 'error';
  connectionError: string | null;
  authReady: boolean;
  cloudUserName: string | null;
  isSignedIn: boolean;
  signingIn: boolean;
  currentHostname: string;
  isLikelyAuthorizedDomain: boolean;
  authSettingsUrl: string;
  muted: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onCloudSignIn: () => void;
  onCloudSignInRedirect: () => void;
  onCloudSignOut: () => void;
  onStartSolo: (name: string, color: string, continueSaved: boolean, avatarStyle: AvatarStyle) => void;
  onStartMultiplayer: (name: string, color: string, roomCode?: string, avatarStyle?: AvatarStyle) => void;
  onStartDirectMultiplayer: (name: string, color: string, roomCode?: string, avatarStyle?: AvatarStyle) => void;
}

const KEY_ART_URL = '/src/assets/images/island_title_keyart_1797071733549.jpg';

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSavedSolo,
  initialRoomCode,
  connectionStatus,
  connectionError,
  authReady,
  cloudUserName,
  isSignedIn,
  signingIn,
  currentHostname,
  isLikelyAuthorizedDomain,
  authSettingsUrl,
  muted,
  isFullscreen,
  onToggleMute,
  onToggleFullscreen,
  onCloudSignIn,
  onCloudSignInRedirect,
  onCloudSignOut,
  onStartSolo,
  onStartMultiplayer,
  onStartDirectMultiplayer,
}) => {
  const [modeTab, setModeTab] = useState<'solo' | 'coop'>(
    initialRoomCode ? 'coop' : 'solo'
  );
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('tidebreak_player_name') || 'Castaway';
    } catch {
      return 'Castaway';
    }
  });
  const [selectedColor, setSelectedColor] = useState<string>(SURVIVOR_COLORS[0]);
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>(() => {
    try {
      const saved = localStorage.getItem('tidebreak_avatar_style');
      if (saved === 'heroine' || saved === 'queen' || saved === 'explorer') return saved;
    } catch {
      // ignore
    }
    return 'heroine';
  });
  const [roomInput, setRoomInput] = useState<string>(initialRoomCode);
  const [imgFailed, setImgFailed] = useState(false);
  const [failedPortraits, setFailedPortraits] = useState<Record<string, boolean>>({});

  const persistName = (val: string) => {
    setPlayerName(val);
    try {
      localStorage.setItem('tidebreak_player_name', val);
    } catch {
      // ignore
    }
  };

  const persistAvatarStyle = (style: AvatarStyle) => {
    setAvatarStyle(style);
    try {
      localStorage.setItem('tidebreak_avatar_style', style);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (cloudUserName && playerName === 'Castaway') {
      const first = cloudUserName.split(' ')[0]?.slice(0, 16);
      if (first) persistName(first);
    }
  }, [cloudUserName]);

  // Allow Enter key to launch directly when not typing in room code
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        if (modeTab === 'solo') {
          onStartSolo(playerName, selectedColor, false, avatarStyle);
        } else {
          onStartMultiplayer(playerName, selectedColor, roomInput || undefined, avatarStyle);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modeTab, playerName, selectedColor, avatarStyle, roomInput, onStartSolo, onStartMultiplayer]);

  const isConnecting = connectionStatus === 'connecting';

  return (
    <div className="relative w-full h-full overflow-y-auto overflow-x-hidden bg-[#0e1b22] text-[#f7f1e5]">
      {/* Full-bleed painterly key art backdrop fixed inside viewport */}
      <div className="fixed inset-0 pointer-events-none">
        {!imgFailed ? (
          <img
            src={KEY_ART_URL}
            alt="Tidebreak Survival Island golden hour beach, cabin, shipwreck, and ancient cliffside temple"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div
            className="w-full h-full"
            style={{
              background:
                'radial-gradient(circle at 75% 35%, #f5b841 0%, #1d6b7a 42%, #0c2230 100%)',
            }}
          />
        )}

        {/* Measured left-side scrim preserving the sunlit ocean, shipwreck, temple, and cabin */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(95deg, rgba(11, 20, 26, 0.92) 0%, rgba(11, 20, 26, 0.80) 42%, rgba(11, 20, 26, 0.30) 72%, rgba(11, 20, 26, 0.12) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-28"
          style={{
            background:
              'linear-gradient(to top, rgba(10, 17, 22, 0.90) 0%, rgba(10, 17, 22, 0) 100%)',
          }}
        />
      </div>

      {/* Top-right quick buttons: Fullscreen & Sound */}
      <div className="fixed top-3 right-3 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141d22]/90 border border-[#f5e6cc]/20 text-xs font-semibold text-[#f5efe6] hover:bg-[#1e2c33] transition-colors cursor-pointer whitespace-nowrap"
        >
          {isFullscreen ? (
            <Minimize2 className="w-4 h-4 text-[#34d399]" />
          ) : (
            <Maximize2 className="w-4 h-4 text-[#38bdf8]" />
          )}
          <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141d22]/90 border border-[#f5e6cc]/20 text-xs font-semibold text-[#f5efe6] hover:bg-[#1e2c33] transition-colors cursor-pointer whitespace-nowrap"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-[#fb7185]" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#f5b841]" />
          )}
          <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound On'}</span>
        </button>
      </div>

      {/* Main Left Hero Staging Column — scrolls smoothly on compact Android screens */}
      <div className="relative z-10 min-h-full flex flex-col justify-between px-4 py-5 sm:px-8 sm:py-8 md:px-14 md:py-10 max-w-xl safe-hud">
        {/* Top quiet world kicker */}
        <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-medium tracking-wide text-[#e2d4bc]/85 pr-24 sm:pr-0">
          <Compass className="w-4 h-4 text-[#f5b841] shrink-0" />
          <span className="truncate">4 Island Maps · Story Chapters · Captain Maya · Queen Zara</span>
        </div>

        {/* Center Title Lockup + Play Controls */}
        <div className="my-auto py-3 sm:py-4">
          {/* Bespoke inline SVG game title lockup */}
          <svg
            viewBox="0 0 420 112"
            className="w-full max-w-[270px] sm:max-w-[370px] h-auto mb-2 sm:mb-3 drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)]"
            role="img"
            aria-label="Tidebreak: Survival Island"
          >
            <defs>
              <linearGradient id="goldTitle" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff3c4" />
                <stop offset="52%" stopColor="#f5be3b" />
                <stop offset="100%" stopColor="#c97a16" />
              </linearGradient>
              <linearGradient id="waveAccent" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#34d399" />
              </linearGradient>
            </defs>
            <path
              d="M12 88 Q 52 72, 92 86 T 172 84 T 252 86 T 345 80"
              fill="none"
              stroke="url(#waveAccent)"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <polygon
              points="376,68 382,78 394,80 382,84 376,94 370,84 358,80 370,78"
              fill="#f5be3b"
            />
            <text
              x="8"
              y="68"
              fontFamily="Outfit, sans-serif"
              fontWeight="800"
              fontSize="64"
              letterSpacing="2"
              fill="url(#goldTitle)"
              stroke="#1d1308"
              strokeWidth="3.5"
              paintOrder="stroke"
            >
              TIDEBREAK
            </text>
            <text
              x="12"
              y="107"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="700"
              fontSize="16"
              letterSpacing="5.5"
              fill="#e9dec9"
            >
              SURVIVAL ISLAND
            </text>
          </svg>

          <p className="text-xs sm:text-sm md:text-[15px] leading-relaxed text-[#ddd2c0] max-w-md mb-4 sm:mb-5">
            Rescue Captain Maya, build cabins &amp; bonfires, sail across 4 island worlds,
            duel Dakat Queen Zara, and battle rivals in Cloud PvP.
          </p>

          {/* Compact Play Card */}
          <div className="bg-[#131b20]/95 border border-[#f5e6cc]/15 rounded-xl p-4 sm:p-5 shadow-2xl max-w-md">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0b1115] rounded-lg mb-3.5 sm:mb-4">
              <button
                type="button"
                onClick={() => setModeTab('solo')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  modeTab === 'solo'
                    ? 'bg-[#223039] text-[#fff6e5]'
                    : 'text-[#9aa8b1] hover:text-[#e6edf2]'
                }`}
              >
                <Play className="w-4 h-4 text-[#f5b841]" />
                <span>Solo Island</span>
              </button>
              <button
                type="button"
                onClick={() => setModeTab('coop')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  modeTab === 'coop'
                    ? 'bg-[#223039] text-[#fff6e5]'
                    : 'text-[#9aa8b1] hover:text-[#e6edf2]'
                }`}
              >
                <Users className="w-4 h-4 text-[#fb7185]" />
                <span>PvP Battle</span>
              </button>
            </div>

            {/* Survivor Name & Tunic Color */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-3.5 sm:mb-4">
              <div className="flex-1">
                <label
                  htmlFor="survivor-name"
                  className="block text-xs font-medium text-[#b5c0c7] mb-1"
                >
                  Survivor Name
                </label>
                <input
                  id="survivor-name"
                  type="text"
                  maxLength={16}
                  value={playerName}
                  onChange={(e) => persistName(e.target.value)}
                  placeholder="Castaway"
                  className="w-full px-3 py-2 rounded-lg bg-[#0b1115] border border-[#f5e6cc]/15 text-sm font-medium text-[#fff6e5] placeholder-[#65747e] focus:outline-none focus:border-[#f5b841]"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-[#b5c0c7] mb-1.5">
                  Tunic
                </span>
                <div className="flex items-center gap-2 sm:gap-1.5">
                  {SURVIVOR_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setSelectedColor(col)}
                      aria-label={`Select tunic color ${col}`}
                      className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                        selectedColor === col
                          ? 'scale-115 ring-2 ring-white ring-offset-2 ring-offset-[#131b20]'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Hero Style Selector with Realistic Character Portraits */}
            <div className="mb-3.5 sm:mb-4">
              <span className="block text-xs font-medium text-[#b5c0c7] mb-1.5">
                Choose Your Character
              </span>
              <div className="grid grid-cols-3 gap-2">
                {AVATAR_STYLES.map((style) => {
                  const active = avatarStyle === style.id;
                  const portraitUrl = CHARACTER_PORTRAITS[style.id];
                  const portraitError = Boolean(failedPortraits[style.id]);
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => persistAvatarStyle(style.id)}
                      className={`group relative overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'border-[#fb7185] ring-2 ring-[#fb7185]/45 shadow-lg scale-[1.01]'
                          : 'border-[#f5e6cc]/16 hover:border-[#f5b841]/60'
                      }`}
                    >
                      <div className="relative h-24 sm:h-28 w-full bg-[#1a1518] overflow-hidden">
                        {!portraitError ? (
                          <img
                            src={portraitUrl}
                            alt={`${style.label} — ${style.tagline}`}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedPortraits((prev) => ({ ...prev, [style.id]: true }))
                            }
                            className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-[#241b20]">
                            {style.id === 'queen' ? (
                              <Crown className="w-7 h-7 text-[#f5b841]" />
                            ) : style.id === 'heroine' ? (
                              <Sparkles className="w-7 h-7 text-[#fb7185]" />
                            ) : (
                              <Compass className="w-7 h-7 text-[#38bdf8]" />
                            )}
                          </div>
                        )}
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background:
                              'linear-gradient(to top, rgba(14, 11, 13, 0.94) 0%, rgba(14, 11, 13, 0.35) 45%, rgba(14, 11, 13, 0.04) 100%)',
                          }}
                        />
                        <div className="absolute inset-x-0 bottom-0 p-2">
                          <div className="flex items-center gap-1 text-[11px] sm:text-xs font-display font-bold text-[#fff6e5] leading-tight">
                            {style.id === 'queen' ? (
                              <Crown className="w-3 h-3 text-[#f5b841] shrink-0" />
                            ) : style.id === 'heroine' ? (
                              <Sparkles className="w-3 h-3 text-[#fb7185] shrink-0" />
                            ) : (
                              <Compass className="w-3 h-3 text-[#38bdf8] shrink-0" />
                            )}
                            <span className="truncate">{style.label}</span>
                          </div>
                          <div className="text-[9.5px] text-[#e7d6c6] leading-tight mt-0.5 truncate">
                            {style.tagline}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {modeTab === 'solo' ? (
              <div className="space-y-2.5">
                {hasSavedSolo && (
                  <button
                    type="button"
                    onClick={() => onStartSolo(playerName, selectedColor, true, avatarStyle)}
                    className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] active:scale-[0.99] text-[#17120b] font-display font-bold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    <span>Continue Saved Voyage</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartSolo(playerName, selectedColor, false, avatarStyle)}
                  className={`w-full flex items-center justify-center gap-2 py-3 px-5 rounded-lg font-display font-bold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap ${
                    hasSavedSolo
                      ? 'bg-[#202d35] hover:bg-[#2a3b45] text-[#f5efe6] border border-[#f5e6cc]/15'
                      : 'bg-[#f5b841] hover:bg-[#fbca5c] active:scale-[0.99] text-[#17120b]'
                  }`}
                >
                  {hasSavedSolo ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <Play className="w-5 h-5 fill-current" />
                  )}
                  <span>{hasSavedSolo ? 'Start Fresh Campaign' : 'Start Story Voyage'}</span>
                </button>
                <p className="text-[11px] text-[#b5c0c7] text-center">
                  8 Story Chapters, 4 Unlockable Island Maps &amp; Endless Contracts after Island Mastery!
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#fda4af] leading-snug">
                  Last Survivor Standing! Loot resources, build forts, fight rival players inside the shrinking Storm Zone until 1 Winner remains.
                </p>

                {/* Firebase Cloud PvP Account Strip */}
                {authReady && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0b1115] border border-[#f5e6cc]/12">
                    {isSignedIn ? (
                      <>
                        <span className="text-[11px] font-medium text-[#4ade80] truncate">
                          Cloud PvP Ready · {cloudUserName || playerName}
                        </span>
                        <button
                          type="button"
                          onClick={onCloudSignOut}
                          className="text-[11px] font-semibold text-[#9aa8b1] hover:text-[#fff6e5] cursor-pointer whitespace-nowrap"
                        >
                          Sign out
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-[#cbd5e1] truncate">
                          Sign in to join global Cloud PvP arenas
                        </span>
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={onCloudSignIn}
                          className="px-2.5 py-1 rounded-md bg-white hover:bg-[#f1f5f9] disabled:opacity-60 text-[#0f172a] text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {signingIn ? 'Signing in...' : 'Sign in with Google'}
                        </button>
                      </>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isConnecting || signingIn}
                    onClick={() => onStartMultiplayer(playerName, selectedColor, 'QUICK', avatarStyle)}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[#fb7185] hover:bg-[#fda4af] disabled:opacity-60 active:scale-[0.99] text-[#1f070c] font-display font-bold text-sm transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" />
                    <span>{isConnecting ? 'Joining...' : 'Quick Match'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isConnecting || signingIn}
                    onClick={() => onStartMultiplayer(playerName, selectedColor, undefined, avatarStyle)}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[#38bdf8] hover:bg-[#5ccbfa] disabled:opacity-60 active:scale-[0.99] text-[#081a24] font-display font-bold text-sm transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Create Arena</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                    placeholder="Arena code (e.g. K4X9)"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#0b1115] border border-[#f5e6cc]/15 text-sm font-mono-num uppercase tracking-wider text-[#fff6e5] placeholder-[#65747e] focus:outline-none focus:border-[#38bdf8]"
                  />
                  <button
                    type="button"
                    disabled={isConnecting || signingIn || !roomInput.trim()}
                    onClick={() =>
                      onStartMultiplayer(playerName, selectedColor, roomInput.trim(), avatarStyle)
                    }
                    className="px-4 py-2 rounded-lg bg-[#22333e] hover:bg-[#2e4452] disabled:opacity-45 text-sm font-semibold text-[#f5efe6] border border-[#f5e6cc]/15 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Join Code
                  </button>
                </div>

                {connectionError && (
                  <div className="space-y-1.5 rounded-lg bg-[#2a1216] border border-[#fb7185]/40 p-2.5">
                    <p className="text-[11px] font-medium text-[#fda4af] leading-snug">
                      {connectionError}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={isConnecting || signingIn}
                        onClick={() =>
                          onStartDirectMultiplayer(
                            playerName,
                            selectedColor,
                            roomInput.trim() || 'QUICK',
                            avatarStyle
                          )
                        }
                        className="px-2.5 py-1 rounded bg-[#f5b841] hover:bg-[#fbca5c] text-[#17120b] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        Direct Server PvP (Mobile Data)
                      </button>
                      {!isSignedIn && (
                        <>
                          <button
                            type="button"
                            disabled={signingIn}
                            onClick={onCloudSignInRedirect}
                            className="px-2.5 py-1 rounded bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#081a24] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                          >
                            Try Redirect Sign-In
                          </button>
                          {currentHostname && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(currentHostname).catch(() => {});
                              }}
                              className="px-2.5 py-1 rounded bg-[#1d2830] hover:bg-[#2a3944] text-[#e2e8f0] text-[11px] font-mono-num cursor-pointer whitespace-nowrap"
                            >
                              Copy: {currentHostname}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {!isSignedIn && !isLikelyAuthorizedDomain && currentHostname && (
                  <div className="rounded-lg bg-[#1c1a10] border border-[#f5b841]/35 p-2.5 text-[11px] text-[#fde68a] leading-snug">
                    Running on <span className="font-mono-num font-bold">{currentHostname}</span>. If Google Sign-In shows &ldquo;The requested action is invalid&rdquo;, add this domain under Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains ({authSettingsUrl.replace('https://', '')}).
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Single flat control-hint line */}
        <div className="text-[11px] sm:text-xs font-medium text-[#d7cbb8]/85 tracking-wide pt-2">
          <span className="hidden sm:inline">
            WASD Move · Click / Space Gather &amp; Fight · R Rest / Sit · E Interact · U Upgrade · 1-6 Build · C Craft · M Map
          </span>
          <span className="sm:hidden">
            Touch Joystick Move · Hold Action to Gather &amp; Fight · Tap Build &amp; Place · Fullscreen Supported
          </span>
        </div>
      </div>
    </div>
  );
};
