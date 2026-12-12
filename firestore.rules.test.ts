/**
 * Phase 0 Security Test Specification for Tidebreak Survival Island Firestore Rules.
 * Verifies that all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Arena Create',
    operation: 'create',
    path: '/arenas/K4X9',
    auth: null,
    payload: { code: 'K4X9', hostId: 'anon', phase: 'waiting' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/arenas/K4X9',
    auth: { uid: 'u1', email_verified: false },
    payload: { code: 'K4X9', hostId: 'u1', phase: 'waiting' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() mandates request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Identity Spoofing on Arena Create',
    operation: 'create',
    path: '/arenas/K4X9',
    auth: { uid: 'attacker', email_verified: true },
    payload: { code: 'K4X9', hostId: 'victim', phase: 'waiting' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidArenaCreate() enforces incoming().hostId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Arena Create',
    operation: 'create',
    path: '/arenas/K4X9',
    auth: { uid: 'attacker', email_verified: true },
    payload: { code: 'K4X9', hostId: 'attacker', phase: 'waiting', isAdmin: true },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidArena() enforces data.keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'Terminal State Tampering on Ended Arena',
    operation: 'update',
    path: '/arenas/K4X9',
    auth: { uid: 'host1', email_verified: true },
    payload: { phase: 'active', winnerId: 'attacker' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: "allow update enforces existing().phase != 'ended'",
  },
  {
    id: 6,
    name: 'State Shortcutting Waiting to Ended',
    operation: 'update',
    path: '/arenas/K4X9',
    auth: { uid: 'attacker', email_verified: true },
    payload: { phase: 'ended', winnerId: 'attacker' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: "declare_winner action requires existing().phase == 'active'",
  },
  {
    id: 7,
    name: 'Other Player State Spoofing',
    operation: 'update',
    path: '/arenas/K4X9/players/victim',
    auth: { uid: 'attacker', email_verified: true },
    payload: { hp: 0, alive: false },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'players update requires playerId == request.auth.uid',
  },
  {
    id: 8,
    name: 'Orphaned Subcollection Player Write',
    operation: 'create',
    path: '/arenas/ZZZZ/players/attacker',
    auth: { uid: 'attacker', email_verified: true },
    payload: { uid: 'attacker', arenaId: 'ZZZZ' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'arenaExists(arenaId) Master Gate rejects missing parent arena',
  },
  {
    id: 9,
    name: 'Rival Upgrading or Healing Enemy Structure',
    operation: 'update',
    path: '/arenas/K4X9/structures/st_1',
    auth: { uid: 'rival', email_verified: true },
    payload: { level: 3, hp: 500 },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'Tier 2 rival raid restricts affectedKeys to [hp, updatedAt] and incoming().hp < existing().hp',
  },
  {
    id: 10,
    name: 'Oversized String / Resource Poisoning',
    operation: 'create',
    path: '/arenas/K4X9/players/attacker',
    auth: { uid: 'attacker', email_verified: true },
    payload: { name: 'A'.repeat(500), pingText: 'B'.repeat(500) },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidArenaPlayer() bounds name <= 24 and pingText <= 60',
  },
  {
    id: 11,
    name: 'Backdated Client Timestamp Spoofing',
    operation: 'create',
    path: '/arenas/K4X9/events/ev_1',
    auth: { uid: 'attacker', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 12,
    name: 'Blanket Private Arena Scraping',
    operation: 'list',
    path: '/arenas',
    auth: { uid: 'attacker', email_verified: true },
    expected: 'PERMISSION_DENIED',
    enforcedByRule: "allow list enforces resource.data.isPublic == true && resource.data.phase in ['waiting', 'countdown']",
  },
];
