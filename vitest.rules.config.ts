import { defineConfig } from 'vitest/config';

// Needs the Firebase emulators (Java + firebase-tools): see README, "Crew accounts and leaderboard".
export default defineConfig({ test: { environment: 'node', include: ['tests/rules/*.rules.ts'], fileParallelism: false, testTimeout: 20_000 } });
