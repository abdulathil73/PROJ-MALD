import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";

/**
 * Type-to-search picker. Starts empty (no default), shows matching options while typing,
 * Up/Down to move, Enter to pick, Esc to close, × to clear.
 * With `allowCustom`, Enter on text that matches nothing keeps the typed text as the value.
 */
export default function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Type to search…",
  emptyText = "No matches",
  allowCustom = false,
  className = "",
  inputClassName = "",
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  emptyText?: string;
  allowCustom?: boolean;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
}) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Keep the box text in step when the value changes from outside.
  useEffect(() => { setQuery(value); }, [value]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    // While the box still shows the picked value, list everything so the user can switch easily.
    if (!q || query === value) return options;
    return options.filter(o => o.toLowerCase().includes(q));
  }, [options, query, value]);

  useEffect(() => { setActive(0); }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, value]);

  useEffect(() => {
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (v: string) => {
    onChange(v);
    setQuery(v);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive(i => Math.min(i + 1, Math.max(0, matches.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(i => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const typed = query.trim();
      const exact = options.find(o => o.toLowerCase() === typed.toLowerCase());
      if (open && matches[active]) pick(matches[active]);
      else if (exact) pick(exact);
      else if (allowCustom && typed) pick(typed);
    } else if (e.key === "Escape") {
      if (open) {
        // Close only this list; don't let the page-level Esc (go back) fire.
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        setQuery(value);
      }
    }
  };

  return (
    <div ref={wrapRef} className={`relative ${className}`} {...(open ? { "data-own-escape": "" } : {})}>
      <input
        value={query}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onFocus={e => { setOpen(true); e.currentTarget.select(); }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        className={`w-full pl-3 pr-14 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-sans ${inputClassName}`}
      />
      <div className="absolute inset-y-0 right-2 flex items-center gap-1 text-muted-foreground">
        {(value || query) && (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => { onChange(""); setQuery(""); setOpen(true); }}
            className="p-0.5 rounded hover:bg-secondary hover:text-foreground cursor-pointer"
            title="Clear"
            aria-label="Clear"
          >
            <X size={13} />
          </button>
        )}
        <ChevronDown size={14} className="pointer-events-none" />
      </div>
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute z-50 mt-1 left-0 right-0 max-h-72 overflow-auto overscroll-contain bg-card border border-border rounded-lg shadow-lg py-1 text-xs"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">
              {allowCustom && query.trim() ? <>Press Enter to use “{query.trim()}”</> : emptyText}
            </li>
          ) : (
            matches.map((o, i) => (
              <li
                key={o}
                role="option"
                aria-selected={o === value}
                onMouseDown={e => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
                className={`px-3 py-1.5 cursor-pointer ${i === active ? "bg-primary text-primary-foreground" : o === value ? "bg-primary/10 text-foreground font-semibold" : "text-foreground hover:bg-secondary"}`}
              >
                {o}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
