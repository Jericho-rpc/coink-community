"use client";

import { useTerminalTranslation } from "@/lib/i18n";
import { useState } from "react";
import { useLayoutStore, MAX_SAVED_LAYOUTS } from "@/lib/store/layoutStore";
import { GRID_PRESETS } from "@/lib/layout/gridPanels";
import { Icon } from "@/components/ui/Icons";
import { Menu, MenuSection, Segmented } from "@/components/ui/Primitives";

// Layout mode, presets and saved layouts. Saved layouts persist in this
// browser; the working grid is saved automatically as it changes.

export default function LayoutMenu() {
  const t = useTerminalTranslation();
  const mode = useLayoutStore((s) => s.mode);
  const editing = useLayoutStore((s) => s.editing);
  const saved = useLayoutStore((s) => s.saved);
  const activeId = useLayoutStore((s) => s.activeId);
  const dirty = useLayoutStore((s) => s.dirty);
  const setMode = useLayoutStore((s) => s.setMode);
  const setEditing = useLayoutStore((s) => s.setEditing);
  const applyPreset = useLayoutStore((s) => s.applyPreset);
  const saveAs = useLayoutStore((s) => s.saveAs);
  const saveActive = useLayoutStore((s) => s.saveActive);
  const load = useLayoutStore((s) => s.load);
  const remove = useLayoutStore((s) => s.remove);
  const [name, setName] = useState("");
  const [error, setError] = useState<"missingName" | "tooMany" | null>(null);

  const active = saved.find((s) => s.id === activeId);
  const isGrid = mode === "grid";

  const submit = () => {
    if (!name.trim()) return setError("missingName");
    const exists = saved.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());
    if (!exists && saved.length >= MAX_SAVED_LAYOUTS) return setError("tooMany");
    saveAs(name);
    setName("");
    setError(null);
  };

  return (
    <Menu
      hint={t("Layout")}
      label={
        <>
          <Icon.Grid />
          <span className="hide-compact">{isGrid ? (active ? active.name : t("Grid")) : t("Layout")}</span>
          {isGrid && dirty && <span className="layout-dirty" aria-label={t("Unsaved changes")} />}
        </>
      }
    >
      <div className="layout-menu">
        <div className="layout-menu-row">
          <Segmented
            size="xs"
            value={mode}
            onChange={setMode}
            options={[
              { value: "classic", label: t("Classic"), title: t("Fixed terminal layout") },
              { value: "grid", label: t("Grid"), title: t("Your own arrangement of panels") },
            ]}
            ariaLabel={t("Layout mode")}
          />
          {isGrid && (
            <button type="button" className={`ui-button chip ${editing ? "is-active" : ""}`} onClick={() => setEditing(!editing)}>
              {editing ? t("Done editing") : t("Edit layout")}
            </button>
          )}
        </div>

        {isGrid && (
          <>
            <MenuSection title={t("Start from a preset")}>
              <div className="layout-presets">
                {GRID_PRESETS.map((preset) => (
                  <button key={preset.id} type="button" className="layout-preset" onClick={() => applyPreset(preset.id)} title={t("{0}. Replaces the current grid.", t(preset.description))}>
                    <PresetThumb layout={preset.layout} />
                    <span>{t(preset.name)}</span>
                  </button>
                ))}
              </div>
            </MenuSection>

            <MenuSection title={t("Saved layouts · {0}/{1}", saved.length, MAX_SAVED_LAYOUTS)}>
              {saved.length === 0 && <div className="layout-empty">{t("Save the current grid to switch back to it later.")}</div>}
              {saved.map((entry) => (
                <div key={entry.id} className={`layout-saved ${entry.id === activeId ? "is-active" : ""}`}>
                  <button type="button" className="layout-saved-load" onClick={() => load(entry.id)}>
                    <PresetThumb layout={entry.layout} />
                    <span className="layout-saved-name">{entry.name}</span>
                    {entry.id === activeId && <small>{dirty ? t("edited") : t("in use")}</small>}
                  </button>
                  <button type="button" className="layout-saved-delete" aria-label={t("Delete {0}", entry.name)} title={t("Delete")} onClick={() => remove(entry.id)}>
                    <Icon.Close />
                  </button>
                </div>
              ))}
              {active && dirty && (
                <button type="button" className="ui-button chip is-primary layout-update" onClick={saveActive}>
                  {t("Save changes to “{0}”", active.name)}
                </button>
              )}
            </MenuSection>

            <form
              className="layout-save"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <input
                value={name}
                maxLength={32}
                placeholder={t("Name this layout")}
                aria-label={t("Layout name")}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
              <button type="submit" className="ui-button chip">{t("Save as")}</button>
            </form>
            {error && <div className="layout-error">{error === "missingName" ? t("Give the layout a name") : t("Up to {0} layouts; delete one first", MAX_SAVED_LAYOUTS)}</div>}
            <div className="layout-footnote">{t("Layouts are stored in this browser. Your current grid is kept automatically.")}</div>
          </>
        )}
      </div>
    </Menu>
  );
}

/** Miniature of a layout on a 12×24 grid. */
function PresetThumb({ layout }: { layout: readonly { i: string; x: number; y: number; w: number; h: number }[] }) {
  const rows = Math.max(24, ...layout.map((item) => item.y + item.h));
  return (
    <svg className="layout-thumb" viewBox={`0 0 12 ${rows}`} preserveAspectRatio="none" aria-hidden>
      {layout.map((item) => (
        <rect
          key={item.i}
          x={item.x + 0.25}
          y={item.y + 0.4}
          width={item.w - 0.5}
          height={item.h - 0.8}
          rx={0.6}
          className={item.i === "footprint" ? "is-main" : ""}
        />
      ))}
    </svg>
  );
}
