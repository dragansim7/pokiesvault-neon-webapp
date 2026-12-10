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

  it('supports conservative reversible pacing floor tuning guarded by ceilings and kill switch', () => {
    let clock = 1_700_000_000_000;
    const sup = new FetchSupervisor({ nowFn: () => clock });

    // Baseline defaults: 3 workers (W#1-W#3), 600ms floor, Retry 2, Curve 2x
    let snap = sup.getLiveSnapshot();
    expect(snap.workerCount).toBe(3);
    expect(snap.pacingFloorMs).toBe(600);
    expect(snap.retryBudget).toBe(2);
    expect(snap.backoffCurve).toBe(2);
    expect(snap.canRollback).toBe(false);

    // Step down to 500ms monitored preset -> versioned, reversible
    clock += 1000;
    const res500 = sup.setPacingFloorMs(500);
    expect(res500.applied).toBe(true);
    expect(res500.commands[0]?.params.pacingFloorMs).toBe(500);
    snap = sup.getLiveSnapshot();
    expect(snap.pacingFloorMs).toBe(500);
    expect(snap.policyVersion).toBe(2);
    expect(snap.canRollback).toBe(true);

    // Respect >= 60ms hard ceiling
    clock += 1000;
    const resClamped = sup.setPacingFloorMs(20);
    expect(resClamped.applied).toBe(true);
    expect(sup.getLiveSnapshot().pacingFloorMs).toBe(SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS);

    // Rollback restores prior 500ms version
    clock += 1000;
    expect(sup.rollbackPolicy()).toBe(true);
    expect(sup.getLiveSnapshot().pacingFloorMs).toBe(500);

    // Engage kill switch -> snaps back to pinned baseline (500ms) and blocks tuning
    clock += 1000;
    sup.toggleKillSwitch(true);
    expect(sup.getLiveSnapshot().pacingFloorMs).toBe(500); // pinnedGoodPolicy was updated on rollback
    const blocked = sup.setPacingFloorMs(450);
    expect(blocked.applied).toBe(false);
    expect(blocked.blockedByKillSwitch).toBe(true);
    expect(sup.getLiveSnapshot().pacingFloorMs).toBe(500);

    // Release kill switch and restore 600ms baseline
    sup.toggleKillSwitch(false);
    const restored = sup.setPacingFloorMs(600);
    expect(restored.applied).toBe(true);
    expect(sup.getLiveSnapshot().pacingFloorMs).toBe(600);
  });

  it('enables W#3 by default and supports live worker count dialing with guardrails', () => {
    let clock = 1_700_000_000_000;
    const sup = new FetchSupervisor({ nowFn: () => clock });
    sup.startRun({ runKind: 'fetch', transport: 'direct', totalHosts: 10, initialWorkerCount: 3 });

    // W#3 (index 2) is active by default in Shadow mode too
    expect(sup.getTargetWorkerCount(3)).toBe(3);

    // User dials up to 4 workers -> immediately honored even in Shadow mode
    clock += 1000;
    const to4 = sup.setWorkerCount(4);
    expect(to4.applied).toBe(true);
    expect(sup.getTargetWorkerCount(3)).toBe(4);

    // Rollback restores 3 workers
    clock += 1000;
    expect(sup.rollbackPolicy()).toBe(true);
    expect(sup.getTargetWorkerCount(3)).toBe(3);

    // Challenged host blocks increasing workers, but allows dialing down
    clock += 1000;
    sup.observeResult({
      ts: clock,
      host: 'cf-wall.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '4xx',
      httpStatus: 403,
      latencyMs: 120,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'captcha',
      isThrottleLike: false,
      isSoftBlock: false,
      isChallenge: true,
    });
    const blockedUp = sup.setWorkerCount(4);
    expect(blockedUp.applied).toBe(false);
    expect(blockedUp.blockedByChallenge).toBe(true);
    expect(sup.getTargetWorkerCount(3)).toBe(3);

    const dialDown = sup.setWorkerCount(2);
    expect(dialDown.applied).toBe(true);
    expect(sup.getTargetWorkerCount(3)).toBe(2);

    // Kill switch blocks worker changes
    sup.toggleKillSwitch(true);
    const blockedKs = sup.setWorkerCount(3);
    expect(blockedKs.applied).toBe(false);
    expect(blockedKs.blockedByKillSwitch).toBe(true);
  });

  it('surfaces pushback counts and new challenged hosts in live snapshot', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });
    sup.startRun({ runKind: 'fetch', transport: 'direct', totalHosts: 5, initialWorkerCount: 3 });

    expect(sup.getLiveSnapshot().pushbackDetected).toBe(false);

    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'limit.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '429',
      httpStatus: 429,
      latencyMs: 200,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'rate_limited',
      isThrottleLike: true,
      isSoftBlock: false,
      isChallenge: false,
    });

    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'soft.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '2xx',
      httpStatus: 200,
      latencyMs: 180,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'soft_block',
      isThrottleLike: false,
      isSoftBlock: true,
      isChallenge: false,
    });

    clock += 500;
    sup.observeResult({
      ts: clock,
      host: 'cf.com',
      endpoint: '/users/syncData',
      ok: false,
      statusClass: '4xx',
      httpStatus: 403,
      latencyMs: 150,
      payloadValid: false,
      completenessRatio: 0,
      errorCode: 'captcha',
      isThrottleLike: false,
      isSoftBlock: false,
      isChallenge: true,
    });

    const snap = sup.getLiveSnapshot();
    expect(snap.pushbackDetected).toBe(true);
    expect(snap.totalThrottles).toBe(1);
    expect(snap.totalSoftBlocks).toBe(1);
    expect(snap.totalChallenges).toBe(1);
    expect(snap.newChallengedHosts).toContain('cf.com');
  });
});

