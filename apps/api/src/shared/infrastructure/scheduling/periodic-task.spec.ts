import { PeriodicTask } from './periodic-task.js';

describe('PeriodicTask', () => {
  it('drena sem esperar enquanto a rodada diz que há mais trabalho, e para de forma graciosa', async () => {
    let pending = 3;
    const rounds: number[] = [];
    const task = new PeriodicTask({
      name: 'test',
      intervalMs: 60_000,
      run: async () => {
        rounds.push(pending);
        pending = Math.max(pending - 1, 0);
        return pending > 0;
      },
    });

    task.start();
    await vi.waitFor(() => expect(rounds).toEqual([3, 2, 1]));
    // A 4ª rodada só viria depois de 60s: stop() interrompe a espera e resolve logo.
    await task.stop();
    expect(rounds).toHaveLength(3);
  });

  it('uma rodada que falha não derruba o laço', async () => {
    let calls = 0;
    const task = new PeriodicTask({
      name: 'test',
      intervalMs: 1,
      run: async () => {
        calls++;
        if (calls === 1) throw new Error('falha transitória');
      },
    });

    task.start();
    await vi.waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
    await task.stop();
  });
});
