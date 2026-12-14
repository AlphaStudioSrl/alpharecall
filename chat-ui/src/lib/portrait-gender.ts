/**
 * A built-in portrait always fits the assistant's name (owner 2026-12-14, kanban l2bgf0ltop83: a male face got
 * "Sofia"). The plugin assigns one of its 16 portraits at random (class-ar-settings.php default_bot_avatar_url) and
 * the owner names the assistant separately, so the pair is checked where the image is drawn: the header, the
 * launcher and the editor preview (widget-image-urls.ts), and the picker offers only the faces that fit.
 *
 * Shared by the launcher (no React): plain functions, no imports.
 */

/** assets/img/bot-avatars/provenance.json: 01-07 and 16 are women, 08-15 men. */
const WOMEN = [1, 2, 3, 4, 5, 6, 7, 16];
const MEN = [8, 9, 10, 11, 12, 13, 14, 15];
const ALL = Array.from({ length: 16 }, (_, i) => i + 1);

// Given names whose ending says nothing, or says the wrong thing (Andrea, Luca, Simone are men in Italian).
const FEMALE = new Set(("beatrice alice irene agnese adele rachele noemi ester matilde carmen miriam ines iris nicole chloe zoe " +
  "sophie grace kate claire jane anne rose lucy emily sarah ruth isabel rachel ellen helen karen megan jasmine marie " +
  "elise louise celeste vivienne madison allison abigail charlotte scarlett harper hazel violet").split(" "));
const MALE = new Set(("andrea luca nicola mattia elia enea tobia gianluca battista daniele gabriele emanuele michele simone " +
  "davide samuele raffaele giuseppe achille ettore cesare felice giovanni luigi gianni ivan christian kevin manuel samuel " +
  "nathan jonathan elias joel james john michael david daniel thomas paul mark peter max leo liam noah ethan jack oliver " +
  "simon jacob adam ben tom luke george henry william joseph").split(" "));
// Words an assistant is named after that are not a person's name: their ending is no gender.
const NOT_A_NAME = new Set(("assistente assistenza assistant pizzeria farmacia clinica osteria trattoria bottega casa villa " +
  "agenzia boutique libreria gelateria pasticceria macelleria panetteria enoteca palestra scuola accademia azienda " +
  "studio hotel ristorante negozio centro bot chat chatbot supporto help").split(" "));

/** "f", "m", or null when the name does not say (a business, a brand, an empty field). */
export function nameGender(name: string | null | undefined): "f" | "m" | null {
  const words = String(name || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const first = words[0].normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (FEMALE.has(first)) return "f";
  if (MALE.has(first)) return "m";
  if (NOT_A_NAME.has(first) || !/^[a-z]{3,12}$/.test(first)) return null;
  // Only a name on its own, or one followed by "di ..." / "da ...", reads by its ending ("Sofia", "Sofia di Studio
  // Rossi"); in "Casa Bianca" or "Lumen Group" the first word is not a given name.
  if (words.length > 1 && !/^(di|da|del|della|dello|of|from|@)$/.test(words[1])) return null;
  if (first.endsWith("a")) return "f";
  if (first.endsWith("o")) return "m";
  return null;
}

/** The portrait numbers the picker offers for this name. */
export function portraitsForName(name: string | null | undefined): number[] {
  const gender = nameGender(name);
  return gender === "f" ? WOMEN : gender === "m" ? MEN : ALL;
}

const PORTRAIT = /(\/bot-avatars\/portrait-)(\d{2})(\.webp)(\?.*)?$/;

/**
 * The same image, or, for one of the plugin's portraits that does not fit the name, the portrait at the same place
 * in the other list (always the same one, so a site keeps its face across page views).
 */
export function portraitForName(url: string, name: string | null | undefined): string {
  const match = PORTRAIT.exec(url || "");
  if (!match) return url;
  const number = Number(match[2]);
  const pool = portraitsForName(name);
  if (pool.includes(number)) return url;
  const own = WOMEN.includes(number) ? WOMEN : MEN;
  const swapped = pool[own.indexOf(number) % pool.length];
  return url.replace(PORTRAIT, (_all, head: string, _n: string, ext: string, query?: string) =>
    `${head}${String(swapped).padStart(2, "0")}${ext}${query || ""}`);
}
