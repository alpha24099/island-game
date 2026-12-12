import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BedDouble, Check, Flame, Hand, Pickaxe, Zap } from 'lucide-react';
import { HudSnapshot } from '../game/engine.ts';

interface TouchControlsProps {
  hud: HudSnapshot;
  onMove: (dx: number, dy: number) => void;
  onAttackHeld: (held: boolean) => void;
  onDash: () => void;
  onInteract: () => void;
  onPlaceBuild: () => void;
  onToggleRestOrSit: () => void;
}

const JOYSTICK_SIZE = 112;
const KNOB_SIZE = 46;
const MAX_RADIUS = 36;

export const TouchControls: React.FC<TouchControlsProps> = ({
  hud,
  onMove,
  onAttackHeld,
  onDash,
  onInteract,
  onPlaceBuild,
  onToggleRestOrSit,
}) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const joystickPointerId = useRef<number | null>(null);
  const attackPointerId = useRef<number | null>(null);

  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joystickActive, setJoystickActive] = useState(false);
  const [attackPressed, setAttackPressed] = useState(false);

  // Reset touch inputs cleanly if component unmounts (e.g., modal opens or exit)
  useEffect(() => {
    return () => {
      onMove(0, 0);
      onAttackHeld(false);
    };
  }, [onMove, onAttackHeld]);

  const updateJoystickFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = baseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const rawDx = clientX - cx;
      const rawDy = clientY - cy;
      const dist = Math.hypot(rawDx, rawDy);
      const clamped = Math.min(dist, MAX_RADIUS);
      const angle = Math.atan2(rawDy, rawDx);
      const ox = dist > 1 ? Math.cos(angle) * clamped : 0;
      const oy = dist > 1 ? Math.sin(angle) * clamped : 0;
      setKnobOffset({ x: ox, y: oy });

      // Deadzone of 12% so resting thumb does not jitter
      const norm = clamped / MAX_RADIUS;
      if (norm < 0.12) {
        onMove(0, 0);
      } else {
        onMove((ox / MAX_RADIUS), (oy / MAX_RADIUS));
      }
    },
    [onMove]
  );

  const handleJoystickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerId.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    joystickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setJoystickActive(true);
    updateJoystickFromPoint(e.clientX, e.clientY);
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerId.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateJoystickFromPoint(e.clientX, e.clientY);
  };

  const handleJoystickEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickPointerId.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    joystickPointerId.current = null;
    setJoystickActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handleAttackDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (hud.buildModeKind) {
      onPlaceBuild();
      return;
    }
    attackPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setAttackPressed(true);
    onAttackHeld(true);
  };

  const handleAttackUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (attackPointerId.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    attackPointerId.current = null;
    setAttackPressed(false);
    onAttackHeld(false);
  };

  const showCozyButton =
    hud.activity !== 'active' ||
    hud.nearbyStructure?.kind === 'campfire' ||
    hud.nearbyStructure?.kind === 'house';

  const isBonfireCozy =
    hud.activity === 'sitting_fire' || hud.nearbyStructure?.kind === 'campfire';

  return (
    <div className="pointer-events-none flex items-end justify-between w-full px-1 sm:px-2 pb-1">
      {/* Left Thumb: Virtual Analog Joystick */}
      <div
        ref={baseRef}
        onPointerDown={handleJoystickDown}
        onPointerMove={handleJoystickMove}
        onPointerUp={handleJoystickEnd}
        onPointerCancel={handleJoystickEnd}
        style={{ width: JOYSTICK_SIZE, height: JOYSTICK_SIZE }}
        className={`pointer-events-auto touch-none relative rounded-full border-2 flex items-center justify-center transition-colors select-none ${
          joystickActive
            ? 'bg-[#15120f]/75 border-[#f5b841]/75'
            : 'bg-[#15120f]/55 border-[#f5e6cc]/28'
        }`}
        aria-label="Movement joystick"
      >
        {/* Subtle cardinal direction markers */}
        <span className="pointer-events-none absolute top-2 w-1.5 h-1.5 rounded-full bg-[#f5e6cc]/35" />
        <span className="pointer-events-none absolute bottom-2 w-1.5 h-1.5 rounded-full bg-[#f5e6cc]/35" />
        <span className="pointer-events-none absolute left-2 w-1.5 h-1.5 rounded-full bg-[#f5e6cc]/35" />
        <span className="pointer-events-none absolute right-2 w-1.5 h-1.5 rounded-full bg-[#f5e6cc]/35" />

        {/* Inner guide ring */}
        <div className="pointer-events-none w-14 h-14 rounded-full border border-[#f5e6cc]/15" />

        {/* Draggable Thumb Knob */}
        <div
          style={{
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
          className={`pointer-events-none absolute rounded-full border-2 shadow-lg transition-colors ${
            joystickActive
              ? 'bg-[#f5b841] border-[#fff6d6]'
              : 'bg-[#e6d5bc]/85 border-[#fff6e5]/70'
          }`}
        />
      </div>

      {/* Right Thumb: Ergonomic Action Cluster */}
      <div className="pointer-events-auto touch-none flex flex-col items-end gap-2 select-none">
        {/* Top Row: Optional Cozy Sit/Rest + Interact */}
        <div className="flex items-center gap-2">
          {showCozyButton && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleRestOrSit();
              }}
              aria-label={hud.activity !== 'active' ? 'Stand up' : isBonfireCozy ? 'Sit by bonfire' : 'Rest in cabin'}
              className={`w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center shadow-lg active:scale-95 transition-transform ${
                isBonfireCozy
                  ? 'bg-[#ea580c]/90 border-[#fed7aa] text-white'
                  : 'bg-[#0284c7]/90 border-[#bae6fd] text-white'
              }`}
            >
              {isBonfireCozy ? <Flame className="w-4 h-4" /> : <BedDouble className="w-4 h-4" />}
              <span className="text-[9px] font-bold leading-none mt-0.5">
                {hud.activity !== 'active' ? 'Exit' : isBonfireCozy ? 'Sit' : 'Rest'}
              </span>
            </button>
          )}

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onInteract();
            }}
            aria-label="Interact"
            className={`w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center shadow-lg active:scale-95 transition-all ${
              hud.canInteractLabel
                ? 'bg-[#f5b841]/95 border-[#fff4cc] text-[#171108] scale-105'
                : 'bg-[#1a1612]/80 border-[#f5e6cc]/28 text-[#e8decb]'
            }`}
          >
            <Hand className="w-4 h-4" />
            <span className="text-[9px] font-bold leading-none mt-0.5">
              {hud.canInteractLabel ?? 'Use'}
            </span>
          </button>
        </div>

        {/* Bottom Row: Dash + Primary Attack/Gather (or Build Place) */}
        <div className="flex items-end gap-2.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDash();
            }}
            aria-label="Dash sprint"
            className={`w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center shadow-lg active:scale-95 transition-transform ${
              hud.stamina >= 15
                ? 'bg-[#1e2d38]/88 border-[#38bdf8]/75 text-[#bae6fd]'
                : 'bg-[#1a1612]/65 border-[#f5e6cc]/18 text-[#8c8173]'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span className="text-[9px] font-bold leading-none mt-0.5">Dash</span>
          </button>

          <button
            type="button"
            onPointerDown={handleAttackDown}
            onPointerUp={handleAttackUp}
            onPointerCancel={handleAttackUp}
            aria-label={hud.buildModeKind ? 'Place structure here' : 'Hold to gather or attack'}
            className={`w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center shadow-xl transition-transform ${
              hud.buildModeKind
                ? 'bg-[#10b981] border-[#d1fae5] text-[#052e16] active:scale-95'
                : attackPressed
                  ? 'bg-[#f5b841] border-[#fff7d6] text-[#1a1106] scale-95'
                  : 'bg-[#c2410c]/90 border-[#fdba74]/85 text-[#fff7ed]'
            }`}
          >
            {hud.buildModeKind ? (
              <>
                <Check className="w-6 h-6 stroke-[2.75]" />
                <span className="text-[10px] font-display font-bold leading-none mt-0.5">
                  Place
                </span>
              </>
            ) : (
              <>
                <Pickaxe className="w-6 h-6" />
                <span className="text-[10px] font-display font-bold leading-none mt-0.5">
                  Action
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
