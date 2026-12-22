import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface SelectOptionItem {
  value: string;
  label: string;
  group?: string;
  keywords?: string;
  disabled?: boolean;
}

function getNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getNodeText(node.props?.children);
  }
  return "";
}

export function extractSelectOptions(children: React.ReactNode, group?: string): SelectOptionItem[] {
  const out: SelectOptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (!child || typeof child === "boolean" || typeof child === "string" || typeof child === "number") return;
    if (Array.isArray(child)) {
      out.push(...extractSelectOptions(child, group));
      return;
    }
    if (!React.isValidElement<any>(child)) return;

    if (child.type === React.Fragment) {
      out.push(...extractSelectOptions(child.props?.children, group));
      return;
    }
    if (child.type === "optgroup") {
      const grpLabel = String(child.props?.label || "").trim() || undefined;
      out.push(...extractSelectOptions(child.props?.children, grpLabel));
      return;
    }
    if (child.type === "option") {
      const label = getNodeText(child.props?.children).replace(/\s+/g, " ").trim();
      const rawVal = child.props?.value;
      const value = rawVal !== undefined && rawVal !== null ? String(rawVal) : label;
      out.push({
        value,
        label: label || value,
        group,
        disabled: Boolean(child.props?.disabled),
      });
    }
  });
  return out;
}

const WRAPPER_UTILITY_RE =
  /^(?:(?:2xl|xl|lg|md|sm|min-\[[^\]]+\]|max-\[[^\]]+\]):)?(?:w-|min-w-|max-w-|flex(?:$|-)|grow|shrink|basis-|col-span-|row-span-|self-|justify-self-|order-|m[trblxy]?-)/;

export function splitSelectContainerClasses(className?: string): {
  wrapperClasses: string;
  inputClasses: string;
} {
  if (!className) return { wrapperClasses: "w-full", inputClasses: "" };
  const wrapper: string[] = [];
  const input: string[] = [];
  for (const token of className.trim().split(/\s+/)) {
    if (!token) continue;
    if (WRAPPER_UTILITY_RE.test(token)) {
      wrapper.push(token);
    } else {
      input.push(token);
    }
  }
  const hasWidth = wrapper.some((t) => /(?:^|:)(?:w-|flex-1|flex-\[)/.test(t));
  if (!hasWidth) {
    wrapper.unshift("inline-block");
  }
  return {
    wrapperClasses: wrapper.join(" "),
    inputClasses: input.join(" "),
  };
}

export function filterAndRankOptions(
  options: SelectOptionItem[],
  query: string,
  currentLabel: string
): SelectOptionItem[] {
  const q = query.trim().toLowerCase();
  if (!q || query.trim().toLowerCase() === currentLabel.trim().toLowerCase()) {
    return options;
  }
  const startsWith: SelectOptionItem[] = [];
  const includes: SelectOptionItem[] = [];
  for (const opt of options) {
    const lbl = opt.label.toLowerCase();
    const val = opt.value.toLowerCase();
    const kw = (opt.keywords || "").toLowerCase();
    const grp = (opt.group || "").toLowerCase();
    if (lbl.startsWith(q) || val.startsWith(q)) {
      startsWith.push(opt);
    } else if (lbl.includes(q) || val.includes(q) || kw.includes(q) || grp.includes(q)) {
      includes.push(opt);
    }
  }
  return [...startsWith, ...includes];
}

function usePortalDropdownPosition(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  minWidth = 180
) {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);

  const update = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, minWidth), vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const spaceBelow = vh - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(300, openUp ? spaceAbove : spaceBelow));

    if (openUp) {
      setStyle({
        position: "fixed",
        left,
        bottom: vh - rect.top + 4,
        width,
        maxHeight,
        zIndex: 260,
      });
    } else {
      setStyle({
        position: "fixed",
        left,
        top: rect.bottom + 4,
        width,
        maxHeight,
        zIndex: 260,
      });
    }
  }, [anchorRef, minWidth]);

  useEffect(() => {
    if (!open) {
      setStyle(null);
      return;
    }
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, update]);

  return style;
}

/**
 * Arrow-free type-and-search picker. Shows matching options while typing,
 * Up/Down to move, Enter to pick, Esc to close, × to clear.
 * Accepts either `string[]` or `{ value, label }[]`.
 */
export default function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Type to search…",
  emptyText = "No matches",
  allowCustom = false,
  disabled = false,
  className = "",
  inputClassName = "",
  ariaLabel,
  title,
  inputRef,
  onKeyDown: externalKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  options: (string | SelectOptionItem)[];
  placeholder?: string;
  emptyText?: string;
  allowCustom?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  title?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const normalizedOptions = useMemo<SelectOptionItem[]>(
    () =>
      (options || []).map((o) =>
        typeof o === "string" ? { value: o, label: o } : o
      ),
    [options]
  );

  const selectedOption = useMemo(
    () => normalizedOptions.find((o) => o.value === value),
    [normalizedOptions, value]
  );
  const selectedLabel = selectedOption ? selectedOption.label : value;

  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const innerInputRef = useRef<HTMLInputElement>(null);
  const justFocusedRef = useRef(false);

  useImperativeHandle(inputRef, () => innerInputRef.current as HTMLInputElement);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  const matches = useMemo(
    () => filterAndRankOptions(normalizedOptions, query, selectedLabel),
    [normalizedOptions, query, selectedLabel]
  );

  useEffect(() => {
    if (!open) return;
    const selectedIdx = matches.findIndex((m) => m.value === value && !m.disabled);
    if (query.trim().toLowerCase() === selectedLabel.trim().toLowerCase() && selectedIdx >= 0) {
      setActive(selectedIdx);
    } else {
      const firstEnabled = matches.findIndex((m) => !m.disabled);
      setActive(firstEnabled >= 0 ? firstEnabled : 0);
    }
  }, [query, open, matches, value, selectedLabel]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      setQuery(selectedLabel);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, selectedLabel]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const dropdownStyle = usePortalDropdownPosition(open, wrapRef, 200);

  const pick = (opt: SelectOptionItem) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setQuery(opt.label);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isPlainEnter =
      (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setActive((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
      return;
    }
    if (isPlainEnter) {
      e.preventDefault();
      const typed = query.trim();
      const exact = normalizedOptions.find(
        (o) => !o.disabled && (o.label.toLowerCase() === typed.toLowerCase() || o.value.toLowerCase() === typed.toLowerCase())
      );
      if (open && matches[active] && !matches[active].disabled) {
        pick(matches[active]);
      } else if (exact) {
        pick(exact);
      } else if (allowCustom && typed) {
        onChange(typed);
        setQuery(typed);
        setOpen(false);
      } else {
        setOpen(false);
        setQuery(selectedLabel);
      }
      externalKeyDown?.(e);
      return;
    }
    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        setQuery(selectedLabel);
        return;
      }
    }
    if (e.key === "Tab") {
      setOpen(false);
      setQuery(selectedLabel);
    }
    externalKeyDown?.(e);
  };

  return (
    <div ref={wrapRef} className={`relative ${className}`} {...(open ? { "data-own-escape": "" } : {})}>
      <input
        ref={innerInputRef}
        type="text"
        autoComplete="off"
        disabled={disabled}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => {
          if (disabled) return;
          justFocusedRef.current = true;
          if (e.relatedTarget !== null) setOpen(true);
          e.currentTarget.select();
        }}
        onMouseUp={(e) => {
          if (justFocusedRef.current) {
            e.preventDefault();
            justFocusedRef.current = false;
          }
        }}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        title={title}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        className={`w-full pl-3 ${value || query ? "pr-7" : "pr-3"} py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-sans ${inputClassName}`}
      />
      {!disabled && (value || query) && (
        <div className="absolute inset-y-0 right-1.5 flex items-center text-muted-foreground">
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
              innerInputRef.current?.focus();
            }}
            className="p-0.5 rounded hover:bg-secondary hover:text-foreground cursor-pointer"
            title="Clear"
            aria-label="Clear"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {open &&
        dropdownStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            style={dropdownStyle}
            className="overflow-auto overscroll-contain bg-card border border-border rounded-lg shadow-2xl py-1 text-xs font-sans"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">
                {allowCustom && query.trim() ? <>Press Enter to use “{query.trim()}”</> : emptyText}
              </li>
            ) : (
              matches.map((o, i) => (
                <li
                  key={`${o.value}__${i}`}
                  role="option"
                  aria-selected={o.value === value}
                  aria-disabled={o.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => {
                    if (!o.disabled) setActive(i);
                  }}
                  onClick={() => pick(o)}
                  className={`px-3 py-2 flex items-center justify-between gap-2 ${
                    o.disabled
                      ? "opacity-45 cursor-not-allowed text-muted-foreground"
                      : i === active
                      ? "bg-primary text-primary-foreground cursor-pointer font-semibold"
                      : o.value === value
                      ? "bg-primary/10 text-foreground font-semibold cursor-pointer"
                      : "text-foreground hover:bg-secondary cursor-pointer"
                  }`}
                >
                  <span className="truncate">{o.label}</span>
                  {o.group && (
                    <span className="text-[10px] opacity-75 shrink-0">{o.group}</span>
                  )}
                </li>
              ))
            )}
          </ul>,
          document.body
        )}
    </div>
  );
}

export interface DropInSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "onKeyDown" | "value" | "defaultValue"> {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  options?: SelectOptionItem[];
}

/**
 * Drop-in replacement for native `<select>` that renders an arrow-free type-and-search combobox.
 * Reads `<option>` / `<optgroup>` children directly and emits a standard `onChange` event with `e.target.value`.
 */
export const Select = forwardRef<any, DropInSelectProps>(function Select(
  {
    value,
    defaultValue,
    onChange,
    onKeyDown: externalKeyDown,
    children,
    options: explicitOptions,
    className = "",
    disabled = false,
    required = false,
    placeholder,
    name,
    id,
    title,
    "aria-label": ariaLabel,
    onFocus,
    onBlur,
    onClick,
  },
  forwardedRef
) {
  const options = useMemo(
    () => (explicitOptions ? explicitOptions : extractSelectOptions(children)),
    [explicitOptions, children]
  );

  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() =>
    defaultValue !== undefined && defaultValue !== null
      ? String(defaultValue)
      : options[0]?.value ?? ""
  );
  const currentValue = isControlled ? String(value ?? "") : uncontrolledValue;

  const selectedOption = useMemo(
    () => options.find((o) => o.value === currentValue),
    [options, currentValue]
  );
  const emptyOption = useMemo(() => options.find((o) => o.value === ""), [options]);
  const selectedLabel = selectedOption ? selectedOption.label : currentValue;

  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const innerInputRef = useRef<HTMLInputElement>(null);
  const justFocusedRef = useRef(false);

  useImperativeHandle(forwardedRef, () => innerInputRef.current as HTMLInputElement);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  const matches = useMemo(
    () => filterAndRankOptions(options, query, selectedLabel),
    [options, query, selectedLabel]
  );

  useEffect(() => {
    if (!open) return;
    const selectedIdx = matches.findIndex((m) => m.value === currentValue && !m.disabled);
    if (query.trim().toLowerCase() === selectedLabel.trim().toLowerCase() && selectedIdx >= 0) {
      setActive(selectedIdx);
    } else {
      const firstEnabled = matches.findIndex((m) => !m.disabled);
      setActive(firstEnabled >= 0 ? firstEnabled : 0);
    }
  }, [query, open, matches, currentValue, selectedLabel]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      setQuery(selectedLabel);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, selectedLabel]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const dropdownStyle = usePortalDropdownPosition(open, wrapRef, 190);

  const emitChange = (nextVal: string, nextLabel: string) => {
    if (!isControlled) setUncontrolledValue(nextVal);
    setQuery(nextLabel);
    setOpen(false);
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextVal, name: name || "", id: id || "" },
        currentTarget: { value: nextVal, name: name || "", id: id || "" },
        preventDefault() {},
        stopPropagation() {},
      } as unknown as React.ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isPlainEnter =
      (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setActive((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
      return;
    }
    if (isPlainEnter) {
      e.preventDefault();
      const typed = query.trim();
      const exact = options.find(
        (o) => !o.disabled && (o.label.toLowerCase() === typed.toLowerCase() || o.value.toLowerCase() === typed.toLowerCase())
      );
      if (open && matches[active] && !matches[active].disabled) {
        emitChange(matches[active].value, matches[active].label);
      } else if (exact) {
        emitChange(exact.value, exact.label);
      } else {
        setOpen(false);
        setQuery(selectedLabel);
      }
      externalKeyDown?.(e);
      return;
    }
    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        setQuery(selectedLabel);
        return;
      }
    }
    if (e.key === "Tab") {
      setOpen(false);
      setQuery(selectedLabel);
    }
    externalKeyDown?.(e);
  };

  const { wrapperClasses, inputClasses } = useMemo(
    () => splitSelectContainerClasses(className),
    [className]
  );

  const effectivePlaceholder = placeholder || emptyOption?.label || "Type to search…";

  return (
    <div
      ref={wrapRef}
      className={`relative ${wrapperClasses}`}
      {...(open ? { "data-own-escape": "" } : {})}
    >
      <input
        ref={innerInputRef}
        id={id}
        name={name}
        type="text"
        autoComplete="off"
        disabled={disabled}
        required={required}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => {
          if (disabled) return;
          justFocusedRef.current = true;
          if (e.relatedTarget !== null) setOpen(true);
          e.currentTarget.select();
          (onFocus as any)?.(e);
        }}
        onMouseUp={(e) => {
          if (justFocusedRef.current) {
            e.preventDefault();
            justFocusedRef.current = false;
          }
        }}
        onClick={(e) => {
          if (!disabled) setOpen(true);
          (onClick as any)?.(e);
        }}
        onBlur={(e) => {
          const nextTarget = e.relatedTarget as Node | null;
          if (nextTarget && (wrapRef.current?.contains(nextTarget) || listRef.current?.contains(nextTarget))) {
            return;
          }
          setTimeout(() => {
            const activeEl = document.activeElement;
            if (activeEl && (wrapRef.current?.contains(activeEl) || listRef.current?.contains(activeEl))) return;
            setOpen(false);
            setQuery(selectedLabel);
          }, 120);
          (onBlur as any)?.(e);
        }}
        onKeyDown={handleKeyDown}
        placeholder={effectivePlaceholder}
        title={title || selectedLabel}
        aria-label={ariaLabel || title || effectivePlaceholder}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        className={`w-full ${inputClasses}`}
      />
      {open &&
        dropdownStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            style={dropdownStyle}
            className="overflow-auto overscroll-contain bg-card border border-border rounded-lg shadow-2xl py-1 text-xs font-sans"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">No matching options</li>
            ) : (
              matches.map((o, i) => (
                <li
                  key={`${o.value}__${i}`}
                  role="option"
                  aria-selected={o.value === currentValue}
                  aria-disabled={o.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => {
                    if (!o.disabled) setActive(i);
                  }}
                  onClick={() => {
                    if (!o.disabled) emitChange(o.value, o.label);
                  }}
                  className={`px-3 py-2 flex items-center justify-between gap-2 ${
                    o.disabled
                      ? "opacity-45 cursor-not-allowed text-muted-foreground"
                      : i === active
                      ? "bg-primary text-primary-foreground cursor-pointer font-semibold"
                      : o.value === currentValue
                      ? "bg-primary/10 text-foreground font-semibold cursor-pointer"
                      : "text-foreground hover:bg-secondary cursor-pointer"
                  }`}
                >
                  <span className="truncate">{o.label}</span>
                  {o.group && (
                    <span className="text-[10px] opacity-75 shrink-0">{o.group}</span>
                  )}
                </li>
              ))
            )}
          </ul>,
          document.body
        )}
    </div>
  );
});
