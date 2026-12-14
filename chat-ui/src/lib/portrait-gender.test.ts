import { describe, expect, it } from "vitest";
import { nameGender, portraitForName, portraitsForName } from "./portrait-gender";
import { avatarImageUrl, launcherImageUrl } from "./widget-image-urls";

/**
 * Kanban l2bgf0ltop83: a male face never gets a female name, nor the other way round. The plugin assigns one of
 * its 16 portraits at random (class-ar-settings.php default_bot_avatar_url); 01-07 and 16 are women, 08-15 men
 * (assets/img/bot-avatars/provenance.json).
 */
const BASE = "https://shop.example/wp-content/plugins/alpharecall/assets/img/bot-avatars/";
const portrait = (n: number) => `${BASE}portrait-${String(n).padStart(2, "0")}.webp`;

describe("nameGender", () => {
  it.each(["Sofia", "Giulia", "Beatrice", "Alice", "Emma", "Chloe", "Irene", "Noemi", "sofia", "Sofia di Studio Rossi"])("%s is a woman's name", (name) => {
    expect(nameGender(name)).toBe("f");
  });
  it.each(["Marco", "Luca", "Andrea", "Nicola", "Mattia", "Daniele", "Simone", "Gabriele", "James", "Leo", "Giovanni"])("%s is a man's name", (name) => {
    expect(nameGender(name)).toBe("m");
  });
  it.each(["", "AlphaRecall", "Assistente di Rossi", "Pizzeria", "Assistenza", "Lumen", "Alex", "Studio Bianchi", "Bot"])("%s says nothing", (name) => {
    expect(nameGender(name)).toBeNull();
  });
});

describe("portraitForName", () => {
  it("swaps a man's portrait for a woman's when the name is a woman's, the same one every time", () => {
    const swapped = portraitForName(portrait(10), "Sofia");
    expect(portraitsForName("Sofia")).toContain(Number(swapped.match(/portrait-(\d+)/)![1]));
    expect(portraitForName(portrait(10), "Sofia")).toBe(swapped);
  });

  it("swaps a woman's portrait for a man's when the name is a man's", () => {
    expect(portraitsForName("Marco")).toContain(Number(portraitForName(portrait(3), "Marco").match(/portrait-(\d+)/)![1]));
    expect(portraitsForName("Marco")).toContain(Number(portraitForName(portrait(16), "Marco").match(/portrait-(\d+)/)![1]));
  });

  it("keeps a portrait that already fits, and any portrait when the name says nothing", () => {
    expect(portraitForName(portrait(16), "Giulia")).toBe(portrait(16));
    expect(portraitForName(portrait(9), "Marco")).toBe(portrait(9));
    expect(portraitForName(portrait(9), "Assistente di Rossi")).toBe(portrait(9));
  });

  it("never touches an image that is not one of the plugin's portraits", () => {
    const own = "https://shop.example/wp-content/uploads/2026/12/logo.png";
    expect(portraitForName(own, "Sofia")).toBe(own);
    expect(portraitForName("", "Sofia")).toBe("");
  });

  it("offers only the faces that fit the name in the picker, all of them when it says nothing", () => {
    expect(portraitsForName("Sofia")).toEqual([1, 2, 3, 4, 5, 6, 7, 16]);
    expect(portraitsForName("Marco")).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    expect(portraitsForName("")).toHaveLength(16);
  });
});

describe("the widget's images follow the name", () => {
  it("in the header and on the launcher", () => {
    const config = { chatbotName: "Marco", defaultAvatarUrl: portrait(1), launcherImageMode: "logo" };
    expect(portraitsForName("Marco")).toContain(Number(avatarImageUrl(config).match(/portrait-(\d+)/)![1]));
    expect(launcherImageUrl(config)).toBe(avatarImageUrl(config));
    expect(launcherImageUrl({ ...config, launcherImageMode: undefined })).toBe(avatarImageUrl(config));
  });
});
