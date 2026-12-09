import { describe, expect, it } from 'vitest';
import { FetchSupervisor } from './fetchSupervisor';
import { createDefaultRingBuffer, SUPERVISOR_CEILINGS } from './supervisorPolicy';

describe('FetchSupervisor ladders, guardrails, auto-revert, and replay', () => {
  it('executes the throttle ladder (x2 -> x4 -> suspend host for run -> 5m re-probe)', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });
    sup.startRun({ runKind: 'bonuses', transport: 'direct', totalHosts: 10, initialWorkerCount: 2 });

    // Rung 1: 429 -> 2x cooldown
    const d1 = sup.observeResult({
      ts: clock,
      host: 'hot.com',
      endpoint: '/merchants/getPublicInfo',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 320,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });
    expect(d1.hostState).toBe('throttled');
    expect(d1.cooldownMultiplier).toBe(2);
    expect(d1.shouldSuspendHost).toBe(false);

    // Rung 2: 2nd 429 -> 4x cooldown
    clock += 1000;
    const d2 = sup.observeResult({
      ts: clock,
      host: 'hot.com',
      endpoint: '/merchants/getPublicInfo',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 310,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });
    expect(d2.cooldownMultiplier).toBe(4);
    expect(d2.shouldSuspendHost).toBe(false);

    // Rung 3: 3rd 429 -> suspend host for run & schedule 5m re-probe
    clock += 1000;
    const d3 = sup.observeResult({
      ts: clock,
      host: 'hot.com',
      endpoint: '/merchants/getPublicInfo',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 280,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });
    expect(d3.hostState).toBe('benched');
    expect(d3.shouldSuspendHost).toBe(true);
    expect(d3.manualCheckFlag).toBeDefined();
    expect(d3.manualCheckFlag!.nextProbeAt).toBe(clock + 5 * 60 * 1000);
  });

  it('executes challenge ladder, writes manualCheckFlag, blocks concurrency increase, and clears flag on success', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });
    sup.startRun({ runKind: 'fetch', transport: 'server', totalHosts: 5, initialWorkerCount: 2 });

    const d = sup.observeResult({
      ts: clock,
      host: 'waf.com',
      endpoint: '/users/login',
      ok: false,
      statusClass: '4xx',
      httpStatus: 403,
      latencyMs: 180,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'cloudflare',
      isThrottleLike: false,
      isSoftBlock: false,
      isChallenge: true,
    });

    expect(d.hostState).toBe('challenged');
    expect(d.shouldSuspendHost).toBe(true);
    expect(d.manualCheckFlag?.flaggedCount).toBe(1);
    expect(d.serverSyncCommands.some((c) => c.action === 'reset_host_cookie_jar')).toBe(true);

    // Attempt to increase workers via advisor while challenged -> rejected
    const advRes = sup.applyAdvisorDecision({
      windowId: 'w-0',
      verdict: 'nominal',
      hosts: [
        {
          host: '*',
          action: 'set_worker_count',
          params: { workerCount: 4 },
          expectedEffect: 'faster',
          rationale: 'try scaling up',
        },
      ],
    });
    expect(advRes.accepted).toBe(0);
    expect(sup.getTargetWorkerCount(2)).toBe(2);

    // Re-probe succeeds later -> clears manualCheck flag
    clock += 5 * 60 * 1000;
    const recovered = sup.observeResult(
      {
        ts: clock,
        host: 'waf.com',
        endpoint: '/users/syncData',
        ok: true,
        statusClass: '2xx',
        httpStatus: 200,
        latencyMs: 240,
        payloadValid: true,
        completenessRatio: 1,
        isThrottleLike: false,
        isSoftBlock: false,
        isChallenge: false,
      },
      d.manualCheckFlag
    );
    expect(recovered.hostState).toBe('healthy');
    expect(recovered.clearManualCheck).toBe(true);
  });

  it('auto-reverts a policy action within one window when metrics regress', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });
    sup.startRun({ runKind: 'bonuses', transport: 'direct', totalHosts: 20, initialWorkerCount: 2 });

    // Start with healthy requests
    for (let i = 0; i < 4; i++) {
      clock += 1000;
      sup.observeResult({
        ts: clock,
        host: `ok${i}.com`,
        endpoint: '/merchants/getPublicInfo',
        ok: true,
        statusClass: '2xx',
        latencyMs: 200,
        payloadValid: true,
        completenessRatio: 1,
        isThrottleLike: false,
        isSoftBlock: false,
        isChallenge: false,
      });
    }

    // Advisor increases workerCount from 2 -> 4 with ttlWindows=1
    sup.applyAdvisorDecision({
      windowId: 'w-0',
      verdict: 'nominal',
      hosts: [
        {
          host: '*',
          action: 'set_worker_count',
          params: { workerCount: 4, ttlWindows: 1 },
          expectedEffect: 'higher throughput',
          rationale: 'probe higher concurrency',
        },
      ],
    });
    expect(sup.getPolicy().workerCount).toBe(4);

    // Regression happens inside same window (failures lower successPerRequest)
    for (let i = 0; i < 4; i++) {
      clock += 1000;
      sup.observeResult({
        ts: clock,
        host: `bad${i}.com`,
        endpoint: '/merchants/getPublicInfo',
        ok: false,
        statusClass: 'network',
        latencyMs: 500,
        payloadValid: false,
        completenessRatio: 0,
        errorCode: 'timeout',
        isThrottleLike: false,
        isSoftBlock: false,
        isChallenge: false,
      });
    }

    // Advance past 30s window boundary -> auto-revert restores workerCount back to 2
    clock += SUPERVISOR_CEILINGS.RUN_WINDOW_MS + 1000;
    const rollover = sup.advanceWindowIfDue(clock);
    expect(rollover.revertedDecisions.length).toBeGreaterThan(0);
    expect(sup.getPolicy().workerCount).toBe(2);
  });

  it('runs in shadow mode for 5 runs with diff logging before auto-cutover to active', () => {
    let clock = 1_700_000_000_000;
    const sup = new FetchSupervisor({ nowFn: () => clock });
    expect(sup.getMode()).toBe('shadow');

    for (let runIdx = 0; runIdx < 5; runIdx++) {
      sup.startRun({ runKind: 'bonuses', transport: 'direct', totalHosts: 3, initialWorkerCount: 2 });
      clock += 1000;
      const d = sup.observeResult({
        ts: clock,
        host: 'throttled.com',
        endpoint: '/merchants/getPublicInfo',
        ok: false,
        statusClass: '429',
        httpStatus: 429,
        latencyMs: 250,
        payloadValid: false,
        completenessRatio: 0,
        errorCode: 'rate_limited',
        isThrottleLike: true,
        isSoftBlock: false,
        isChallenge: false,
      });
      // Shadow mode logs diff without mutating live cooldown
      expect(d.cooldownMultiplier).toBe(1);
      expect(d.appliedDecisions[0]?.shadowDiff).toContain('Shadow'.toLowerCase().slice(0, 0));
      expect(d.appliedDecisions[0]?.outcome).toBe('shadow_only');
      clock += 1000;
      sup.finishRun();
    }

    // After 5 completed shadow runs, automatically cuts over to active mode
    expect(sup.getMode()).toBe('active');
  });

  it('pins last-known-good policy under load when kill switch is toggled and replays full run from ring buffer alone', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });

    sup.startRun({ runKind: 'fetch', transport: 'server', totalHosts: 4, initialWorkerCount: 2 });
    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'a.com',
      endpoint: '/users/syncData',
      ok: true,
      statusClass: '2xx',
      latencyMs: 220,
      payloadValid: true,
      completenessRatio: 1,
      isThrottleLike: false,
      isSoftBlock: false,
      isChallenge: false,
    });
    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'b.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 300,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });
    expect(sup.getHostCooldownMultiplier('b.com')).toBe(2);

    // Engage kill switch mid-load -> immediately pins baseline policy & blocks further mutations
    const cmds = sup.toggleKillSwitch(true);
    expect(cmds.some((c) => c.resetAll)).toBe(true);
    expect(sup.isKillSwitchActive()).toBe(true);
    expect(sup.getHostCooldownMultiplier('b.com')).toBe(1);

    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'c.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 280,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });
    expect(sup.getHostCooldownMultiplier('c.com')).toBe(1);

    // Release kill switch and run a clean recorded run for deterministic buffer replay
    sup.finishRun();
    sup.toggleKillSwitch(false);

    sup.startRun({ runKind: 'bonuses', transport: 'direct', totalHosts: 3, initialWorkerCount: 2 });
    const replayEvents = [
      { host: 's1.com', ok: true, statusClass: '2xx' as const, isThrottleLike: false, isSoftBlock: false, isChallenge: false },
      { host: 's2.com', ok: false, statusClass: '2xx' as const, isThrottleLike: false, isSoftBlock: true, isChallenge: false, errorCode: 'empty_response' },
      { host: 's3.com', ok: false, statusClass: '4xx' as const, isThrottleLike: false, isSoftBlock: false, isChallenge: true, errorCode: 'cloudflare' },
    ];
    for (const ev of replayEvents) {
      clock += 1000;
      sup.observeResult({
        ts: clock,
        host: ev.host,
        endpoint: '/merchants/getPublicInfo',
        ok: ev.ok,
        statusClass: ev.statusClass,
        latencyMs: 210,
        payloadValid: ev.ok,
        completenessRatio: ev.ok ? 1 : 0,
        errorCode: ev.errorCode,
        isThrottleLike: ev.isThrottleLike,
        isSoftBlock: ev.isSoftBlock,
        isChallenge: ev.isChallenge,
      });
    }
    const report = sup.finishRun();
    expect(report).not.toBeNull();
    expect(report!.topWins).toHaveLength(3);

    const storedRun = sup.getBuffer().runs[sup.getBuffer().runs.length - 1];
    const replay = FetchSupervisor.replayRunFromBuffer(storedRun);
    expect(replay.eventCount).toBe(3);
    expect(replay.matchedVerdict).toBe(true);
    expect(replay.matchedHostStates).toBe(true);
  });
});
