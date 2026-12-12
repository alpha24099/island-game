# Tidebreak Survival Island — Firestore Security Specification

## 1. Data Invariants
1. **Verified Auth Required**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`. No PII (email, phone, address) is stored in any Firestore document.
2. **Master Gate**: Every `players`, `structures`, and `events` document under `/arenas/{arenaId}` requires the parent `/arenas/{arenaId}` document to exist. Subcollection reads and writes (except creating one's own initial player doc when joining) require active membership in `/arenas/{arenaId}/players/$(request.auth.uid)`.
3. **Identity Integrity**:
   - An `Arena` creator must set `hostId == request.auth.uid`; `hostId`, `code`, `seed`, `isPublic`, and `createdAt` are immutable.
   - An `ArenaPlayer` doc can ONLY be created, updated, or deleted at `/arenas/{arenaId}/players/$(request.auth.uid)` with `uid == request.auth.uid` and `arenaId == arenaId`.
   - An `ArenaStructure` creator must set `ownerId == request.auth.uid` and `arenaId == arenaId`; `ownerId`, `id`, `arenaId`, `kind`, `x`, `y`, and `createdAt` are immutable.
   - An `ArenaEvent` is strictly append-only (`allow update, delete: if false`) with `actorId == request.auth.uid`.
4. **Terminal State Locking**: Once an `Arena` reaches `phase == 'ended'`, NO further updates to that `Arena` document are permitted. Rematches create a fresh `Arena`.
5. **Strict Action-Based Updates & Tiered Permissions**:
   - `Arena`: Only `start_countdown`, `activate_match`, and `declare_winner` transitions are allowed by arena members while `existing().phase != 'ended'`.
   - `ArenaStructure`: Tier 1 (Owner) may upgrade/repair (`level`, `hp`, `maxHp`, `updatedAt`); Tier 2 (Rival arena member) may ONLY deal raid damage (`hp`, `updatedAt` with `incoming().hp < existing().hp`).
6. **Temporal Integrity & Path Hardening**: Every single-doc operation validates ID format/length via `isValidId()` / `isValidArenaCode()`, every string has explicit `.size()` bounds, and `createdAt`/`updatedAt` strictly equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Arena Create**: No `request.auth` attempting `create` on `/arenas/ABCD`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` attempting `create` on `/arenas/ABCD`.
3. **Identity Spoofing on Arena Create**: `hostId: "victim_uid"` when `request.auth.uid == "attacker_uid"`.
4. **Shadow Field Injection (Ghost Field)**: Creating an `Arena` with extra key `isAdmin: true`.
5. **Terminal State Tampering**: Updating `/arenas/ABCD` when `existing().phase == 'ended'` to change `winnerId` or reopen `phase: 'active'`.
6. **State Shortcutting**: Jumping `/arenas/ABCD` directly from `phase: 'waiting'` to `phase: 'ended'` with a forged `winnerId`.
7. **Other Player State Spoofing**: `attacker_uid` attempting to update `/arenas/ABCD/players/victim_uid` to set `hp: 0, alive: false`.
8. **Orphaned Subcollection Write**: Creating `/arenas/ZZZZ/players/attacker_uid` when `/arenas/ZZZZ` does not exist.
9. **Rival Healing/Upgrading Enemy Structure**: Non-owner attempting to increase `hp` or `level` on `/arenas/ABCD/structures/s1`.
10. **Oversized String / Resource Poisoning**: Creating `/arenas/ABCD/players/attacker_uid` with a 500-character `name` or `pingText`.
11. **Backdated Timestamp Spoofing**: Creating `/arenas/ABCD/events/ev1` with client timestamp `createdAt != request.time`.
12. **Blanket Private Arena Scraping**: `list` query on `/arenas` without filtering `isPublic == true && phase in ['waiting', 'countdown']`.
