import { expect, it } from "vitest";
import { amount, Signal } from "./motion";

it("adds each control's share of the calibrated mic level and caps the result", () => {
  const control = { base: 20, influence: 20, enabled: true };
  expect([-5, 0, 50, 100, 110].map((n) => amount(control, n))).toEqual([20, 20, 30, 40, 40]);
  expect(amount({ ...control, enabled: false }, 100)).toBe(20);
  expect(amount({ ...control, base: 90 }, 100)).toBe(100);
  expect(amount({ ...control, base: 250 }, 50, 2000)).toBe(260);
});

it("delivers the current level on subscription and skips duplicates", () => {
  const signal = new Signal();
  const levels: number[] = [];
  signal.set(15);
  const stop = signal.subscribe((n) => levels.push(n));
  signal.set(15);
  signal.set(40);
  stop();
  signal.set(20);
  expect(levels).toEqual([15, 40]);
});
