import { describe, expect, it } from "vitest";
import {
  answeredShare, averageLabel, fillPlaceholders, filterReplies, fold, greetingName, insertReply, isNewTag, matchParts, rowMatchParts,
  slashQuery, tagChoices, type SavedReply,
} from "./inbox-tools-model";

const replies: SavedReply[] = [
  { id: 1, name: "Orari di apertura", body: "Siamo aperti dal lunedì al venerdì." },
  { id: 2, name: "Reso", body: "Ciao {nome}, per il reso hai 14 giorni. Trovi gli orari del ritiro sul sito." },
  { id: 3, name: "Perché non rispondiamo", body: "Rispondiamo entro un giorno lavorativo." },
];

describe("slashQuery", () => {
  it("reads a composer that is only a slash and a few words", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/orari")).toBe("orari");
    expect(slashQuery("/orari di ")).toBe("orari di");
  });
  it("is not a query when the composer holds anything else", () => {
    for (const text of ["", "ciao /orari", "/orari\nciao", "//", "/a/b", ` /orari`, `/${"x".repeat(41)}`]) {
      expect(slashQuery(text)).toBeNull();
    }
  });
});

describe("filterReplies", () => {
  it("shows every reply for an empty query", () => {
    expect(filterReplies(replies, "  ")).toEqual(replies);
  });
  it("puts the name matches first, then the text matches", () => {
    expect(filterReplies(replies, "orari").map((r) => r.id)).toEqual([1, 2]);
  });
  it("ignores capitals and accents", () => {
    expect(filterReplies(replies, "PERCHE").map((r) => r.id)).toEqual([3]);
    expect(fold("Lunedì Ètà")).toBe("lunedi eta");
  });
  it("finds nothing for a word no reply has", () => {
    expect(filterReplies(replies, "zzz")).toEqual([]);
  });
});

describe("fillPlaceholders", () => {
  it("fills the values the conversation has", () => {
    const filled = fillPlaceholders("Ciao {nome}, qui {azienda}. Rif. {riferimento}\n{operatore}", {
      nome: "Mario", azienda: "Studio Rossi", riferimento: "K7M2QX", operatore: "Giulia",
    });
    expect(filled).toEqual({ text: "Ciao Mario, qui Studio Rossi. Rif. K7M2QX\nGiulia", missing: null });
  });
  it("leaves a placeholder without a value as written and points at the first one", () => {
    const filled = fillPlaceholders("Ciao {nome}, rif. {riferimento}. {nome}!", { nome: " ", riferimento: null });
    expect(filled.text).toBe("Ciao {nome}, rif. {riferimento}. {nome}!");
    expect(filled.text.slice(filled.missing!.start, filled.missing!.end)).toBe("{nome}");
    expect(filled.missing!.start).toBe(5);
  });
  it("points at the missing one after a filled one has changed the length", () => {
    const filled = fillPlaceholders("{azienda}: ciao {nome}", { azienda: "Trattoria Da Pino" });
    expect(filled.text).toBe("Trattoria Da Pino: ciao {nome}");
    expect(filled.text.slice(filled.missing!.start, filled.missing!.end)).toBe("{nome}");
  });
  it("does not touch braces that are not placeholders, or a value that looks like one", () => {
    expect(fillPlaceholders("{prezzo} e {Nome}", { nome: "Mario" }).text).toBe("{prezzo} e {Nome}");
    expect(fillPlaceholders("{nome}", { nome: "{azienda}", azienda: "X" }).text).toBe("{azienda}");
  });
});

describe("greetingName", () => {
  it("is the first name", () => {
    expect(greetingName("Mario Rossi")).toBe("Mario");
    expect(greetingName("  Anna  ")).toBe("Anna");
  });
  it("is empty for a visitor number, an address or nothing", () => {
    for (const name of ["Visitatore 18131", "mario@example.com", "", null, undefined]) expect(greetingName(name)).toBe("");
  });
});

describe("insertReply", () => {
  const filled = { text: "Ciao {nome}, grazie.", missing: { start: 5, end: 11 } };
  it("replaces a slash query or an empty box", () => {
    expect(insertReply("/gra", filled)).toEqual(filled);
    expect(insertReply("  \n", filled)).toEqual(filled);
  });
  it("goes under what was already written, and moves the selection with it", () => {
    const out = insertReply("Buongiorno,  \n", filled);
    expect(out.text).toBe("Buongiorno,\n\nCiao {nome}, grazie.");
    expect(out.text.slice(out.missing!.start, out.missing!.end)).toBe("{nome}");
  });
});

describe("matchParts", () => {
  it("cuts the snippet around the hit", () => {
    expect(matchParts({ text: "… vorrei un RIMBORSO per …", start: 12, length: 8 })).toEqual(["… vorrei un ", "RIMBORSO", " per …"]);
  });
  it("never reads past the text", () => {
    expect(matchParts({ text: "abc", start: 2, length: 50 })).toEqual(["ab", "c", ""]);
    expect(matchParts({ text: "abc", start: 9, length: 2 })).toEqual(["abc", "", ""]);
    expect(matchParts({ text: "abc", start: -3, length: 1 })).toEqual(["", "a", "bc"]);
  });
});

describe("rowMatchParts", () => {
  it("keeps a short lead as it is", () => {
    expect(rowMatchParts({ text: "Vorrei un rimborso oggi", start: 10, length: 8 })).toEqual(["Vorrei un ", "rimborso", " oggi"]);
  });
  it("cuts a long lead at a word so the hit shows in the row", () => {
    const text = "… le scarpe ma sono di un numero più piccolo. Vorrei un rimborso oppure";
    expect(rowMatchParts({ text, start: text.indexOf("rimborso"), length: 8 })).toEqual(["… Vorrei un ", "rimborso", " oppure"]);
  });
  it("cuts inside a word only when the lead is one long word", () => {
    expect(rowMatchParts({ text: "abcdefghijklmnopqrstuvwxyzHIT", start: 26, length: 3 }, 5)).toEqual(["… vwxyz", "HIT", ""]);
  });
});

describe("tags", () => {
  const all = [{ id: 1, name: "Rimborso" }, { id: 2, name: "Spedizione" }, { id: 3, name: "Urgente" }];
  it("offers the tags the conversation does not carry, narrowed by what is typed", () => {
    expect(tagChoices(all, [all[0]], "").map((t) => t.id)).toEqual([2, 3]);
    expect(tagChoices(all, [all[0]], "URG").map((t) => t.id)).toEqual([3]);
    expect(tagChoices(all, all, "")).toEqual([]);
  });
  it("knows a new name from one of the list in other capitals", () => {
    expect(isNewTag(all, "  rimborso ")).toBe(false);
    expect(isNewTag(all, "Reso")).toBe(true);
    expect(isNewTag(all, "   ")).toBe(false);
  });
});

describe("the satisfaction number", () => {
  it("shows the average with one decimal in the dashboard's language", () => {
    expect(averageLabel(4.25, "it")).toBe("4,3");
    expect(averageLabel(5, "en")).toBe("5.0");
    expect(averageLabel(null, "it")).toBe("");
  });
  it("gives the share of asked questions that were answered", () => {
    expect(answeredShare({ asked: 8, answered: 3 })).toBe(38);
    expect(answeredShare({ asked: 0, answered: 0 })).toBe(0);
  });
});
