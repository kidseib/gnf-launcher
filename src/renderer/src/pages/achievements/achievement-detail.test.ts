import assert from "node:assert/strict";
import { it } from "node:test";
import type { UserAchievement } from "@types";
import { getAchievementDetailView } from "./achievement-detail.js";

const achievement = (
  overrides: Partial<UserAchievement> = {}
): UserAchievement =>
  ({
    name: "ACH_CARTOGRAPHER",
    displayName: "Cartographer",
    description: "Fill in the map.",
    icon: "https://example.test/cartographer.png",
    icongray: "https://example.test/cartographer-gray.png",
    hidden: false,
    unlocked: true,
    unlockTime: 1_700_000_000_000,
    globalUnlockPercentage: 23.4,
    points: 15,
    imageUrl: "https://example.test/souvenir.png",
    ...overrides,
  }) as UserAchievement;

it("shows the local name, description and icon", () => {
  const view = getAchievementDetailView(achievement());

  assert.equal(view.title, "Cartographer");
  assert.equal(view.description, "Fill in the map.");
  assert.equal(view.icon, "https://example.test/cartographer.png");
  assert.equal(view.souvenir, "https://example.test/souvenir.png");
  assert.equal(view.unlockPercentage, 23.4);
  assert.equal(view.points, 15);
});

it("falls back to the raw name and gray icon when the catalogue data is thin", () => {
  const view = getAchievementDetailView(
    achievement({
      displayName: "",
      description: "   ",
      icon: "",
      icongray: "https://example.test/cartographer-gray.png",
    })
  );

  assert.equal(view.title, "ACH_CARTOGRAPHER");
  assert.equal(view.description, null);
  assert.equal(view.icon, "https://example.test/cartographer-gray.png");
});

it("has no fields to show when a row carries no icons at all", () => {
  const view = getAchievementDetailView(
    achievement({ icon: "", icongray: "" })
  );

  assert.equal(view.icon, null);
});

it("has no progress numbers when the row does not carry them", () => {
  const view = getAchievementDetailView(
    achievement({ globalUnlockPercentage: null, points: undefined })
  );

  assert.equal(view.unlockPercentage, null);
  assert.equal(view.points, null);
});

it("does not offer a souvenir for a locked achievement", () => {
  const view = getAchievementDetailView(
    achievement({ unlocked: false, unlockTime: null })
  );

  assert.equal(view.souvenir, null);
  assert.equal(view.unlocked, false);
  assert.equal(view.unlockTime, null);
});

it("keeps the local text when the souvenir image is missing", () => {
  const view = getAchievementDetailView(achievement({ imageUrl: null }));

  assert.equal(view.title, "Cartographer");
  assert.equal(view.description, "Fill in the map.");
  assert.equal(view.souvenir, null);
});
