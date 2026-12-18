export interface Clock { now(): Date }
export const systemClock: Clock = { now: () => new Date() };
export class FixedClock implements Clock {
  constructor(private instant: Date) {}
  now(): Date { return new Date(this.instant); }
  advance(milliseconds: number): void { this.instant = new Date(this.instant.getTime() + milliseconds); }
}
