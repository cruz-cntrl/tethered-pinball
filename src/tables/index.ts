import { TABLE as RAVENMOOR } from '../config/table.ts';
import type { TableDef } from '../config/table.ts';
import type { TableRules } from '../game/game.ts';
import type { Progress } from '../game/progress.ts';
import { RavenmoorRules } from '../rules/ravenmoor.ts';
import { HALCYON } from '../config/halcyon.ts';
import { HalcyonRules } from '../rules/halcyon.ts';

/** A playable machine: its table geometry, its rules, and whether the player has unlocked it. */
export interface Machine {
  id: string;
  name: string;
  /** One line of lore for the machine-select screen. */
  tagline: string;
  def: TableDef;
  createRules(params: URLSearchParams): TableRules;
  isUnlocked(p: Progress): boolean;
  /** Shown on the locked cabinet. */
  lockText: string;
}

export const MACHINES: Machine[] = [
  {
    id: 'ravenmoor',
    name: 'RAVENMOOR SIGNAL',
    tagline: 'Ravenmoor Asylum, 1944. The Warden still hears the broadcast.',
    def: RAVENMOOR,
    createRules: (params) => new RavenmoorRules({ wardenReady: params.get('warden') === '1' }),
    isUnlocked: () => true,
    lockText: '',
  },
  {
    id: 'halcyon',
    name: 'HALCYON SIGNAL STATION',
    tagline: 'The transmitter that started it all. Cut the signal at its source.',
    def: HALCYON,
    createRules: (params) => new HalcyonRules({ motherReady: params.get('mother') === '1' }),
    isUnlocked: (p) => p.wardenDefeated,
    lockText: 'DEFEAT THE WARDEN TO UNLOCK',
  },
];

export function machineById(id: string | null): Machine | undefined {
  return MACHINES.find((m) => m.id === id);
}
