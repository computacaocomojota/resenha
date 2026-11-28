export interface ParticipantSnapshot {
  id: string;
  name: string;
  colorIndex: number;
}

const AVATAR_PALETTE = [
  { bg: 'bg-[#D94E28]/14', text: 'text-[#A33112]', border: 'border-[#D94E28]/35', dot: '#D94E28' },
  { bg: 'bg-[#166534]/14', text: 'text-[#14532D]', border: 'border-[#166534]/35', dot: '#166534' },
  { bg: 'bg-[#B45309]/14', text: 'text-[#78350F]', border: 'border-[#B45309]/35', dot: '#B45309' },
  { bg: 'bg-[#1D4ED8]/14', text: 'text-[#1E3A8A]', border: 'border-[#1D4ED8]/35', dot: '#1D4ED8' },
  { bg: 'bg-[#0F766E]/14', text: 'text-[#115E59]', border: 'border-[#0F766E]/35', dot: '#0F766E' },
  { bg: 'bg-[#9D174D]/14', text: 'text-[#831843]', border: 'border-[#9D174D]/35', dot: '#9D174D' },
  { bg: 'bg-[#4338CA]/14', text: 'text-[#312E81]', border: 'border-[#4338CA]/35', dot: '#4338CA' },
  { bg: 'bg-[#4D7C0F]/14', text: 'text-[#365314]', border: 'border-[#4D7C0F]/35', dot: '#4D7C0F' },
] as const;

export type ParticipantColorStyle = (typeof AVATAR_PALETTE)[number];

/**
 * Rich Entity representing a friend participating in the bill split.
 */
export class Participant {
  readonly id: string;
  private _name: string;
  readonly colorIndex: number;

  constructor(params: { id: string; name: string; colorIndex: number }) {
    const trimmed = params.name.trim();
    if (!trimmed) {
      throw new Error('Participant name cannot be empty.');
    }
    this.id = params.id;
    this._name = trimmed;
    this.colorIndex = Math.abs(params.colorIndex) % AVATAR_PALETTE.length;
  }

  get name(): string {
    return this._name;
  }

  get initials(): string {
    const parts = this._name.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  get colorStyle(): ParticipantColorStyle {
    return AVATAR_PALETTE[this.colorIndex];
  }

  rename(newName: string): void {
    const trimmed = newName.trim();
    if (!trimmed) {
      throw new Error('Participant name cannot be empty.');
    }
    this._name = trimmed;
  }

  toSnapshot(): ParticipantSnapshot {
    return {
      id: this.id,
      name: this._name,
      colorIndex: this.colorIndex,
    };
  }

  static fromSnapshot(snapshot: ParticipantSnapshot): Participant {
    return new Participant(snapshot);
  }
}
