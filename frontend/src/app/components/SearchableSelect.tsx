import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const MAX_RENDERED_DROPDOWN_OPTIONS = 120;

export function shouldOpenDropdownOnTrigger(
  trigger: "click" | "arrow" | "clear" | "input",
  openOnlyOnType: boolean,
  nextValue = ""
): boolean {
  if (trigger === "input") {
    return openOnlyOnType ? nextValue.trim().length > 0 : true;
  }
  return !openOnlyOnType;
}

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
const SearchableSelect = memo(function SearchableSelect({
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
  openOnlyOnType = false,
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
  openOnlyOnType?: boolean;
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
  const interactingWithListRef = useRef(false);

  useImperativeHandle(inputRef, () => innerInputRef.current as HTMLInputElement);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  const matches = useMemo(
    () => (open ? filterAndRankOptions(normalizedOptions, query, selectedLabel) : []),
    [open, normalizedOptions, query, selectedLabel]
  );
  const visibleMatches = useMemo(
    () => (matches.length > MAX_RENDERED_DROPDOWN_OPTIONS ? matches.slice(0, MAX_RENDERED_DROPDOWN_OPTIONS) : matches),
    [matches]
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

  const isDropdownOpen = open && (!openOnlyOnType || query.trim().length > 0);

  const adaptiveMinWidth = useMemo(() => {
    if (!isDropdownOpen) return 200;
    let maxLen = 0;
    for (const o of normalizedOptions) {
      if (o.label.length > maxLen) maxLen = o.label.length;
    }
    return maxLen >= 28 ? 380 : maxLen >= 18 ? 260 : 200;
  }, [isDropdownOpen, normalizedOptions]);

  const dropdownStyle = usePortalDropdownPosition(isDropdownOpen, wrapRef, adaptiveMinWidth);

  const pick = (opt: SelectOptionItem) => {
    if (opt.disabled) return;
    interactingWithListRef.current = false;
    onChange(opt.value);
    setQuery(opt.label);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isPlainEnter =
      (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isDropdownOpen) {
        if (shouldOpenDropdownOnTrigger("arrow", openOnlyOnType)) setOpen(true);
      } else {
        setActive((i) => Math.min(i + 1, Math.max(0, visibleMatches.length - 1)));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isDropdownOpen) {
        if (shouldOpenDropdownOnTrigger("arrow", openOnlyOnType)) setOpen(true);
      } else {
        setActive((i) => Math.max(i - 1, 0));
      }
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
    <div ref={wrapRef} className={`relative ${className}`} {...(isDropdownOpen ? { "data-own-escape": "" } : {})}>
      <input
        ref={innerInputRef}
        type="text"
        autoComplete="off"
        disabled={disabled}
        value={query}
        onChange={(e) => {
          const nextVal = e.target.value;
          setQuery(nextVal);
          setOpen(shouldOpenDropdownOnTrigger("input", openOnlyOnType, nextVal));
        }}
        onFocus={(e) => {
          if (disabled) return;
          justFocusedRef.current = true;
          e.currentTarget.select();
        }}
        onMouseUp={(e) => {
          if (justFocusedRef.current) {
            e.preventDefault();
            justFocusedRef.current = false;
          }
        }}
        onClick={() => {
          if (!disabled && shouldOpenDropdownOnTrigger("click", openOnlyOnType)) setOpen(true);
        }}
        onBlur={(e) => {
          if (interactingWithListRef.current) return;
          const nextTarget = e.relatedTarget as Node | null;
          if (nextTarget && (wrapRef.current?.contains(nextTarget) || listRef.current?.contains(nextTarget))) {
            return;
          }
          if (nextTarget) {
            setOpen(false);
            setQuery(selectedLabel);
            return;
          }
          setTimeout(() => {
            if (interactingWithListRef.current) return;
            const activeEl = document.activeElement;
            if (activeEl && (wrapRef.current?.contains(activeEl) || listRef.current?.contains(activeEl))) return;
            setOpen(false);
            setQuery(selectedLabel);
          }, 150);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        title={title}
        role="combobox"
        aria-expanded={isDropdownOpen}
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
              setOpen(shouldOpenDropdownOnTrigger("clear", openOnlyOnType));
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
      {isDropdownOpen &&
        dropdownStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            style={dropdownStyle}
            onPointerDown={() => {
              interactingWithListRef.current = true;
            }}
            onPointerUp={() => {
              setTimeout(() => {
                interactingWithListRef.current = false;
              }, 0);
            }}
            onPointerCancel={() => {
              interactingWithListRef.current = false;
            }}
            className="overflow-auto overscroll-contain bg-card border border-border rounded-lg shadow-2xl py-1 text-xs font-sans"
          >
            {visibleMatches.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">
                {allowCustom && query.trim() ? <>Press Enter to use “{query.trim()}”</> : emptyText}
              </li>
            ) : (
              <>
                {visibleMatches.map((o, i) => (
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
                ))}
                {matches.length > visibleMatches.length && (
                  <li className="px-3 py-1.5 text-[10px] text-muted-foreground border-t border-border/60">
                    Showing {visibleMatches.length} of {matches.length} — type to filter
                  </li>
                )}
              </>
            )}
          </ul>,
          document.body
        )}
    </div>
  );
});

export default SearchableSelect;

export interface DropInSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "onKeyDown" | "value" | "defaultValue"> {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  options?: SelectOptionItem[];
  /** When true, the dropdown only opens while the user is actively typing non-empty text (never on focus, click, or arrow press on an untouched field). */
  openOnlyOnType?: boolean;
}

/**
 * Drop-in replacement for native `<select>` that renders an arrow-free type-and-search combobox.
 * Reads `<option>` / `<optgroup>` children directly and emits a standard `onChange` event with `e.target.value`.
 */
export const Select = memo(forwardRef<any, DropInSelectProps>(function Select(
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
    openOnlyOnType = false,
    ...restProps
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
  const interactingWithListRef = useRef(false);

  useImperativeHandle(forwardedRef, () => innerInputRef.current as HTMLInputElement);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  const matches = useMemo(
    () => (open ? filterAndRankOptions(options, query, selectedLabel) : []),
    [open, options, query, selectedLabel]
  );
  const visibleMatches = useMemo(
    () => (matches.length > MAX_RENDERED_DROPDOWN_OPTIONS ? matches.slice(0, MAX_RENDERED_DROPDOWN_OPTIONS) : matches),
    [matches]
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

  const isDropdownOpen = open && (!openOnlyOnType || query.trim().length > 0);

  const adaptiveMinWidth = useMemo(() => {
    if (!isDropdownOpen) return 190;
    let maxLen = 0;
    for (const o of options) {
      if (o.label.length > maxLen) maxLen = o.label.length;
    }
    return maxLen >= 28 ? 380 : maxLen >= 18 ? 260 : 190;
  }, [isDropdownOpen, options]);

  const dropdownStyle = usePortalDropdownPosition(isDropdownOpen, wrapRef, adaptiveMinWidth);

  const emitChange = (nextVal: string, nextLabel: string) => {
    interactingWithListRef.current = false;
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
      if (!isDropdownOpen) {
        if (shouldOpenDropdownOnTrigger("arrow", openOnlyOnType)) setOpen(true);
      } else {
        setActive((i) => Math.min(i + 1, Math.max(0, visibleMatches.length - 1)));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isDropdownOpen) {
        if (shouldOpenDropdownOnTrigger("arrow", openOnlyOnType)) setOpen(true);
      } else {
        setActive((i) => Math.max(i - 1, 0));
      }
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

  const dataAttrs = useMemo(() => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(restProps)) {
      if (k.startsWith("data-")) out[k] = v;
    }
    return out;
  }, [restProps]);

  return (
    <div
      ref={wrapRef}
      className={`relative ${wrapperClasses}`}
      {...(isDropdownOpen ? { "data-own-escape": "" } : {})}
    >
      <input
        {...dataAttrs}
        ref={innerInputRef}
        id={id}
        name={name}
        type="text"
        autoComplete="off"
        disabled={disabled}
        required={required}
        value={query}
        onChange={(e) => {
          const nextVal = e.target.value;
          setQuery(nextVal);
          setOpen(shouldOpenDropdownOnTrigger("input", openOnlyOnType, nextVal));
        }}
        onFocus={(e) => {
          if (disabled) return;
          justFocusedRef.current = true;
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
          if (!disabled && shouldOpenDropdownOnTrigger("click", openOnlyOnType)) setOpen(true);
          (onClick as any)?.(e);
        }}
        onBlur={(e) => {
          if (interactingWithListRef.current) return;
          const nextTarget = e.relatedTarget as Node | null;
          if (nextTarget && (wrapRef.current?.contains(nextTarget) || listRef.current?.contains(nextTarget))) {
            return;
          }
          if (nextTarget) {
            setOpen(false);
            setQuery(selectedLabel);
          } else {
            setTimeout(() => {
              if (interactingWithListRef.current) return;
              const activeEl = document.activeElement;
              if (activeEl && (wrapRef.current?.contains(activeEl) || listRef.current?.contains(activeEl))) return;
              setOpen(false);
              setQuery(selectedLabel);
            }, 150);
          }
          (onBlur as any)?.(e);
        }}
        onKeyDown={handleKeyDown}
        placeholder={effectivePlaceholder}
        title={title || selectedLabel}
        aria-label={ariaLabel || title || effectivePlaceholder}
        role="combobox"
        aria-expanded={isDropdownOpen}
        aria-autocomplete="list"
        className={`w-full ${inputClasses}`}
      />
      {isDropdownOpen &&
        dropdownStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            style={dropdownStyle}
            onPointerDown={() => {
              interactingWithListRef.current = true;
            }}
            onPointerUp={() => {
              setTimeout(() => {
                interactingWithListRef.current = false;
              }, 0);
            }}
            onPointerCancel={() => {
              interactingWithListRef.current = false;
            }}
            className="overflow-auto overscroll-contain bg-card border border-border rounded-lg shadow-2xl py-1 text-xs font-sans"
          >
            {visibleMatches.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">No matching options</li>
            ) : (
              <>
                {visibleMatches.map((o, i) => (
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
                ))}
                {matches.length > visibleMatches.length && (
                  <li className="px-3 py-1.5 text-[10px] text-muted-foreground border-t border-border/60">
                    Showing {visibleMatches.length} of {matches.length} — type to filter
                  </li>
                )}
              </>
            )}
          </ul>,
          document.body
        )}
    </div>
  );
}));

export interface InlineTypeaheadState {
  activeLetter: string;
  matchIndex: number;
  displayedValue: string;
}

/**
 * Pure state machine for keyboard-first inline category selection (no dropdown):
 * - Typing an alphabet (e.g. "D") immediately fills the first matching option ("Dhal").
 * - Typing a different alphabet (e.g. "S", "R", "P") jumps immediately to the first option starting with that letter.
 * - Typing the same alphabet again or pressing ArrowDown cycles to the NEXT option starting with that letter;
 *   ArrowUp cycles to the previous matching option.
 * - Pressing ArrowDown/ArrowUp before typing a letter cycles through all options.
 */
export function stepInlineTypeahead(
  options: string[],
  state: InlineTypeaheadState,
  action:
    | { type: "char"; char: string }
    | { type: "next" }
    | { type: "prev" }
    | { type: "backspace" }
    | { type: "reset"; value: string }
): InlineTypeaheadState {
  const cleanOptions = (options || []).map((o) => String(o || "").trim()).filter(Boolean);

  if (action.type === "reset") {
    return {
      activeLetter: "",
      matchIndex: 0,
      displayedValue: String(action.value || ""),
    };
  }

  if (action.type === "backspace") {
    return {
      activeLetter: "",
      matchIndex: 0,
      displayedValue: "",
    };
  }

  if (cleanOptions.length === 0) {
    return state;
  }

  if (action.type === "char") {
    const ch = String(action.char || "").trim().toLowerCase();
    if (!ch) return state;
    const matches = cleanOptions.filter((o) => o.toLowerCase().startsWith(ch));
    if (matches.length === 0) return state;

    if (state.activeLetter === ch) {
      const nextIdx = (state.matchIndex + 1) % matches.length;
      return {
        activeLetter: ch,
        matchIndex: nextIdx,
        displayedValue: matches[nextIdx],
      };
    }

    return {
      activeLetter: ch,
      matchIndex: 0,
      displayedValue: matches[0],
    };
  }

  if (action.type === "next" || action.type === "prev") {
    const dir = action.type === "next" ? 1 : -1;
    if (state.activeLetter) {
      const matches = cleanOptions.filter((o) => o.toLowerCase().startsWith(state.activeLetter));
      if (matches.length > 0) {
        const nextIdx = (state.matchIndex + dir + matches.length) % matches.length;
        return {
          activeLetter: state.activeLetter,
          matchIndex: nextIdx,
          displayedValue: matches[nextIdx],
        };
      }
    }

    const curIdx = cleanOptions.findIndex(
      (o) => o.toLowerCase() === state.displayedValue.trim().toLowerCase()
    );
    const nextIdx =
      curIdx >= 0
        ? (curIdx + dir + cleanOptions.length) % cleanOptions.length
        : dir > 0
        ? 0
        : cleanOptions.length - 1;
    return {
      activeLetter: "",
      matchIndex: nextIdx,
      displayedValue: cleanOptions[nextIdx],
    };
  }

  return state;
}

export interface InlineTypeaheadSelectProps {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  emptyPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

/**
 * Arrow-free, dropdown-free inline typeahead input box for rapid keyboard selection.
 * Typing a letter fills the matching option directly in the box; Down/Up arrows cycle
 * through options starting with that letter; Enter commits the shown option.
 */
export const InlineTypeaheadSelect = memo(forwardRef<HTMLInputElement, InlineTypeaheadSelectProps>(
  function InlineTypeaheadSelect(
    {
      value,
      options,
      onChange,
      placeholder = "Type a letter (e.g. D)...",
      emptyPlaceholder = "-- No Options --",
      disabled = false,
      required = false,
      className = "",
      ariaLabel,
      title,
    },
    forwardedRef
  ) {
    const cleanOptions = useMemo(
      () => (options || []).map((o) => String(o || "").trim()).filter(Boolean),
      [options]
    );

    const [state, setState] = useState<InlineTypeaheadState>(() => ({
      activeLetter: "",
      matchIndex: 0,
      displayedValue: value || "",
    }));

    const innerInputRef = useRef<HTMLInputElement>(null);
    const lastCommittedRef = useRef<string>(value || "");

    useImperativeHandle(forwardedRef, () => innerInputRef.current as HTMLInputElement);

    useEffect(() => {
      lastCommittedRef.current = value || "";
      setState({
        activeLetter: "",
        matchIndex: 0,
        displayedValue: value || "",
      });
    }, [value]);

    // Highlight the auto-completed suffix after the typed letter so the user sees both letter + completion
    useEffect(() => {
      const el = innerInputRef.current;
      if (!el || document.activeElement !== el) return;
      if (state.activeLetter && state.displayedValue.length > state.activeLetter.length) {
        try {
          el.setSelectionRange(state.activeLetter.length, state.displayedValue.length);
        } catch {}
      }
    }, [state]);

    const commitValue = useCallback(
      (nextVal: string) => {
        const clean = String(nextVal || "").trim();
        if (clean && clean !== lastCommittedRef.current) {
          lastCommittedRef.current = clean;
          onChange(clean);
        } else if (!clean && lastCommittedRef.current !== "") {
          lastCommittedRef.current = "";
          onChange("");
        }
      },
      [onChange]
    );

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (disabled) return;
      const isPlainEnter =
        (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "next" }));
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "prev" }));
        return;
      }

      if (isPlainEnter) {
        e.preventDefault();
        const chosen = state.displayedValue || (cleanOptions.length > 0 ? cleanOptions[0] : "");
        if (chosen) {
          commitValue(chosen);
          setState({ activeLetter: "", matchIndex: 0, displayedValue: chosen });
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        setState({ activeLetter: "", matchIndex: 0, displayedValue: lastCommittedRef.current });
        return;
      }

      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "backspace" }));
        return;
      }

      if (e.key === "Tab") {
        if (state.displayedValue) {
          commitValue(state.displayedValue);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "char", char: e.key }));
      }
    };

    // Fallback for soft/mobile keyboards that do not emit printable e.key in keyDown
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (disabled) return;
      const raw = e.target.value;
      if (!raw) {
        setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "backspace" }));
        return;
      }
      const typedChar = raw.slice(-1);
      setState((prev) => stepInlineTypeahead(cleanOptions, prev, { type: "char", char: typedChar }));
    };

    return (
      <input
        ref={innerInputRef}
        type="text"
        autoComplete="off"
        disabled={disabled || cleanOptions.length === 0}
        required={required}
        value={state.displayedValue}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onFocus={(e) => {
          if (!disabled) {
            try {
              e.currentTarget.select();
            } catch {}
          }
        }}
        onBlur={() => {
          if (state.displayedValue) {
            commitValue(state.displayedValue);
            setState({ activeLetter: "", matchIndex: 0, displayedValue: state.displayedValue });
          } else {
            setState({ activeLetter: "", matchIndex: 0, displayedValue: lastCommittedRef.current });
          }
        }}
        placeholder={cleanOptions.length === 0 ? emptyPlaceholder : placeholder}
        aria-label={ariaLabel || title || placeholder}
        title={
          title ||
          "Type a letter to fill matching category, press Down/Up arrow for next match, press Enter to select"
        }
        className={className}
      />
    );
  }
));
