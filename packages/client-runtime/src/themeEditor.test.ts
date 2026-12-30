import { describe, expect, it } from "vite-plus/test";

import {
  readMobileThemeImport,
  setThemeDraftAdvanced,
  setThemeDraftColor,
  themeDraft,
  themeDraftProblem,
  themeDraftSections,
  themeFromDraft,
} from "./themeEditor.ts";

const file = JSON.stringify({
  version: 1,
  name: "Rosewood",
  appearance: "dark",
  colors: { canvas: "#20100f", accent: "tomato" },
});

describe("theme editor", () => {
  it("keeps an unfinished color out of the theme and stops the save", () => {
    let draft = { ...themeDraft(null), name: "Mine" };
    draft = setThemeDraftColor(draft, "dark", "accent", "#ff0000");
    draft = setThemeDraftColor(draft, "dark", "canvas", "#12");
    expect(themeDraftProblem(draft, [])?.appearance).toBe("dark");
    draft = setThemeDraftColor(draft, "dark", "canvas", "#101010");
    expect(themeDraftProblem(draft, [])).toBeNull();
    expect(themeFromDraft(draft)).toMatchObject({ id: "mine", managed: true });
    expect(themeDraftProblem(draft, [themeFromDraft(draft)])).not.toBeNull();
  });

  it("opens an imported theme with every color, so saving keeps them", () => {
    const { theme } = readMobileThemeImport(file, []);
    const draft = themeDraft(theme);
    expect(draft.advanced).toBe(true);
    expect(themeDraftSections(draft, "dark").length).toBeGreaterThan(1);
    expect(themeFromDraft(draft)).toEqual(theme);
    expect(themeFromDraft(setThemeDraftAdvanced(draft, false)).colors).not.toEqual(theme.colors);
  });
});
