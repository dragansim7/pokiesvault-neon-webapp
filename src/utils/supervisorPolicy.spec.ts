import { describe, expect, it } from 'vitest';
import {
  appendRunToRingBuffer,
  createDefaultRingBuffer,
  deserializeSupervisorBuffer,
  pushPolicyVersion,
  rollbackPolicyVersion,
  serializeSupervisorBuffer,
  SUPERVISOR_CEILINGS,
  SupervisorRunRecord,
  validateAndClampDecision,
} from './supervisorPolicy';

describe('supervisorPolicy ceiling validation & transport gating', () => {
  it('rejects every out-of-ceiling proposal in the fixture set', () => {
    const outOfCeilingFixtures = [
      {
        name: 'workers above ceiling (5 > 4)',
        transport: 'direct' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'nominal',
          hosts: [
            {
              host: '*',
              action: 'set_worker_count',
              params: { workerCount: 5 },
              expectedEffect: 'faster',
              rationale: 'too many workers',
            },
          ],
        },
      },
      {
        name: 'workers below ceiling (0 < 1)',
        transport: 'direct' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'nominal',
          hosts: [
            {
              host: '*',
              action: 'set_worker_count',
              params: { workerCount: 0 },
              expectedEffect: 'stop',
              rationale: 'zero workers',
            },
          ],
        },
      },
      {
        name: 'cooldown multiplier above 6x',
        transport: 'direct' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'backing_off',
          hosts: [
            {
              host: '9au.com',
              action: 'set_host_cooldown_multiplier',
              params: { cooldownMultiplier: 8 },
              expectedEffect: 'slow down',
              rationale: 'exceeds 6x',
            },
          ],
        },
      },
      {
        name: 'pacing floor below 60ms',
        transport: 'server' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'nominal',
          hosts: [
            {
              host: '9au.com',
              action: 'set_pacing_floor_ms',
              params: { pacingFloorMs: 25 },
              expectedEffect: 'speed up',
              rationale: 'below 60ms floor',
            },
          ],
        },
      },
      {
        name: 'pacing floor above 2000ms',
        transport: 'server' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'backing_off',
          hosts: [
            {
              host: '9au.com',
              action: 'set_pacing_floor_ms',
              params: { pacingFloorMs: 4500 },
              expectedEffect: 'back off',
              rationale: 'above 2000ms ceiling',
            },
          ],
        },
      },
      {
        name: 'retry budget above 3',
        transport: 'server' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'nominal',
          hosts: [
            {
              host: '*',
              action: 'set_retry_budget',
              params: { retryBudget: 6 },
              expectedEffect: 'more retries',
              rationale: 'exceeds retry ceiling',
            },
          ],
        },
      },
      {
        name: 'server-only action proposed in direct mode',
        transport: 'direct' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'backing_off',
          hosts: [
            {
              host: '9au.com',
              action: 'reset_host_cookie_jar',
              params: {},
              expectedEffect: 'reset cookies',
              rationale: 'not available in direct mode',
            },
          ],
        },
      },
      {
        name: 'unknown action',
        transport: 'server' as const,
        payload: {
          windowId: 'w-1',
          verdict: 'nominal',
          hosts: [
            {
              host: '*',
              action: 'rewrite_parser_schema',
              params: {},
              expectedEffect: 'mutate schema',
              rationale: 'forbidden',
            },
          ],
        },
      },
    ];

    for (const fixture of outOfCeilingFixtures) {
      const result = validateAndClampDecision(fixture.payload, fixture.transport, {
        strictRejectOutOfCeiling: true,
      });
      expect(result.valid, fixture.name).toBe(false);
      expect(result.decision.hosts.length, fixture.name).toBe(0);
      expect(result.rejected.length, fixture.name).toBeGreaterThan(0);
    }
  });

  it('rejects concurrency increases while any host is challenged', () => {
    const res = validateAndClampDecision(
      {
        windowId: 'w-2',
        verdict: 'backing_off',
        hosts: [
          {
            host: '*',
            action: 'set_worker_count',
            params: { workerCount: 4 },
            expectedEffect: 'increase workers',
            rationale: 'test',
          },
        ],
      },
      'direct',
      { anyHostChallenged: true, currentWorkerCount: 2 }
    );
    expect(res.valid).toBe(false);
    expect(res.decision.hosts).toHaveLength(0);
  });

  it('supports policy versioning, one-click rollback, and 20-run ring buffer serialization', () => {
    const now = 1_700_000_000_000;
    let buf = createDefaultRingBuffer(now);
    expect(buf.mode).toBe('shadow');
    expect(buf.currentPolicy.version).toBe(1);
    expect(buf.currentPolicy.workerCount).toBe(3);
    expect(buf.currentPolicy.pacingFloorMs).toBe(600);
    expect(buf.currentPolicy.retryBudget).toBe(2);
    expect(buf.currentPolicy.backoffCurve).toBe(2);

    pushPolicyVersion(buf, { ...buf.currentPolicy, workerCount: 4, pacingFloorMs: 500 }, 'tune', now + 1000);
    expect(buf.currentPolicy.version).toBe(2);
    expect(buf.currentPolicy.workerCount).toBe(4);
    expect(buf.currentPolicy.pacingFloorMs).toBe(500);

    const rolled = rollbackPolicyVersion(buf, undefined, now + 2000);
    expect(rolled).not.toBeNull();
    expect(buf.currentPolicy.workerCount).toBe(3);
    expect(buf.currentPolicy.pacingFloorMs).toBe(600);
    expect(buf.currentPolicy.version).toBe(3);

    for (let i = 0; i < 25; i++) {
      const rec: SupervisorRunRecord = {
        runId: `run-${i}`,
        runKind: 'bonuses',
        transport: 'direct',
        mode: 'shadow',
        startedAt: now + i * 1000,
        endedAt: now + i * 1000 + 500,
        finalVerdict: 'nominal',
        initialPolicy: buf.currentPolicy,
        finalPolicy: buf.currentPolicy,
        windows: [],
        decisions: [],
        events: [],
        hostStates: {},
        advisorCalls: 0,
        advisorCostUsd: 0,
      };
      buf = appendRunToRingBuffer(buf, rec);
    }
    expect(buf.runs).toHaveLength(SUPERVISOR_CEILINGS.RING_BUFFER_MAX_RUNS);
    expect(buf.runs[0].runId).toBe('run-5');

    const roundTrip = deserializeSupervisorBuffer(serializeSupervisorBuffer(buf), now);
    expect(roundTrip.runs).toHaveLength(20);
    expect(roundTrip.currentPolicy.version).toBe(3);
  });
});
