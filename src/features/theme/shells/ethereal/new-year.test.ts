import { expect, it } from "vitest";
import {
  celebrationYear,
  isFireworksSeason,
  isNewYearCelebration,
  isNewYearSeason,
} from "./new-year";

it("keeps the celebration to 31 Dec – 1 Jan, every year", () => {
  expect(isNewYearCelebration(new Date(2026, 11, 30, 23, 59))).toBe(false);
  expect(isNewYearCelebration(new Date(2026, 11, 31, 0, 0))).toBe(true);
  expect(isNewYearCelebration(new Date(2027, 0, 1, 23, 59))).toBe(true);
  // Music and fireworks switch themselves off on 2 Jan…
  expect(isNewYearCelebration(new Date(2027, 0, 2, 0, 0))).toBe(false);
  // …and the same window returns the next year untouched.
  expect(isNewYearCelebration(new Date(2027, 11, 31, 12, 0))).toBe(true);
  expect(isNewYearCelebration(new Date(2028, 0, 1, 12, 0))).toBe(true);
  expect(isNewYearCelebration(new Date(2028, 0, 2, 0, 0))).toBe(false);
});

it("stops the fireworks on 2 Jan while the season runs to 15 Jan", () => {
  expect(isFireworksSeason(new Date(2026, 11, 1))).toBe(true);
  expect(isFireworksSeason(new Date(2027, 0, 1, 23, 59))).toBe(true);
  expect(isFireworksSeason(new Date(2027, 0, 2, 0, 0))).toBe(false);
  expect(isFireworksSeason(new Date(2026, 10, 30))).toBe(false);
  expect(isNewYearSeason(new Date(2027, 0, 15))).toBe(true);
  expect(isNewYearSeason(new Date(2027, 0, 16))).toBe(false);
});

it("names the year being welcomed", () => {
  expect(celebrationYear(new Date(2026, 11, 31))).toBe(2027);
  expect(celebrationYear(new Date(2027, 0, 1))).toBe(2027);
});
