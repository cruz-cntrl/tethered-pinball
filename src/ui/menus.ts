import type { Machine } from '../tables/index.ts';

export interface MachineCard {
  machine: Machine;
  unlocked: boolean;
  best: number;
  /** Campaign progress line, e.g. "MISSIONS 2/5" ('' when nothing is logged). */
  log: string;
}

/**
 * Machine select: a cabinet card per machine. Locked machines flicker like a dead cabinet and show what unlocks
 * them; tapping an unlocked one starts it.
 */
export function showMachineSelect(
  parent: HTMLElement,
  cards: MachineCard[],
  onPick: (m: Machine) => void,
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'select';
  root.innerHTML = `
    <header>
      <h1>TETHERED</h1>
      <p>PINBALL · HALCYON SIGNAL CORPS ARCHIVE</p>
    </header>
    <div class="cabinets"></div>
    <footer>Choose a machine</footer>`;
  const list = root.querySelector('.cabinets')!;
  for (const c of cards) {
    const card = document.createElement('button');
    card.className = `cabinet ${c.unlocked ? '' : 'locked'} cabinet-${c.machine.id}`;
    card.disabled = !c.unlocked;
    card.dataset.machine = c.machine.id;
    card.innerHTML = `
      <span class="name">${c.machine.name}</span>
      <span class="tagline">${c.unlocked ? c.machine.tagline : '█▓▒░ SIGNAL LOST ░▒▓█'}</span>
      <span class="status">${c.unlocked ? [c.log, c.best ? `BEST ${c.best.toLocaleString('en-US')}` : 'PRESS TO PLAY'].filter(Boolean).join(' · ') : `🔒 ${c.machine.lockText}`}</span>`;
    if (c.unlocked) card.addEventListener('click', () => onPick(c.machine));
    list.appendChild(card);
  }
  parent.appendChild(root);
  return root;
}

export interface PauseActions {
  /** Flip the sound setting; returns the new state (true = on). */
  toggleSound(): boolean;
  resume(): void;
  restart(): void;
  toggleProfile(): void;
  machines(): void;
}

/** Pause menu (opened by tapping the DMD, or Esc / P). */
export class PauseMenu {
  readonly root: HTMLElement;

  constructor(parent: HTMLElement, profileLabel: string, soundOn: boolean, actions: PauseActions) {
    this.root = document.createElement('div');
    this.root.className = 'pause';
    this.root.innerHTML = `
      <div class="panel">
        <h2>PAUSED</h2>
        <button data-act="resume">RESUME</button>
        <button data-act="sound">SOUND: ${soundOn ? 'ON' : 'OFF'}</button>
        <button data-act="profile">PHYSICS: ${profileLabel}</button>
        <button data-act="restart">RESTART GAME</button>
        <button data-act="machines">MACHINES</button>
      </div>`;
    const map: Record<string, () => void> = {
      resume: actions.resume,
      profile: actions.toggleProfile,
      restart: actions.restart,
      machines: actions.machines,
      sound: () => {
        const on = actions.toggleSound();
        const btn = this.root.querySelector<HTMLButtonElement>('button[data-act="sound"]');
        if (btn) btn.textContent = `SOUND: ${on ? 'ON' : 'OFF'}`;
      },
    };
    this.root.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act;
      if (act) map[act]();
      else if (e.target === this.root) actions.resume();
    });
    parent.appendChild(this.root);
  }

  set open(v: boolean) {
    this.root.classList.toggle('show', v);
  }
}
