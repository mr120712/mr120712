// @polsia:user-owned — menu «Lingua» della landing pubblica: tendina animata (apertura a sipario,
// bordo luminoso che gira, voci a cascata) al posto della <select> nativa. Accessibile come una
// listbox: frecce, Home/Fine, Invio/Spazio, Esc, lettera iniziale; si chiude cliccando fuori.
'use client';

import { Check, ChevronDown, Globe } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import styles from './language-menu.module.css';

export interface LanguageOption<T extends string> {
  code: T;
  label: string;
}

interface LanguageMenuProps<T extends string> {
  value: T;
  options: readonly LanguageOption<T>[];
  /** Nome accessibile del menu («Lingua», «Language», …). */
  label: string;
  onChange: (code: T) => void;
}

export function LanguageMenu<T extends string>({
  value,
  options,
  label,
  onChange,
}: LanguageMenuProps<T>) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.code === value),
    ),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.code === value) ?? options[0];

  const close = useCallback((focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  const openMenu = () => {
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.code === value),
      ),
    );
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onPointer = (event: PointerEvent | MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open, close]);

  const pick = (index: number) => {
    const option = options[index];
    if (!option) return;
    if (option.code !== value) onChange(option.code);
    close();
  };

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((i) => (i >= last ? 0 : i + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((i) => (i <= 0 ? last : i - 1));
        break;
      case 'Home':
        event.preventDefault();
        setActive(0);
        break;
      case 'End':
        event.preventDefault();
        setActive(last);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        pick(active);
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        close(false);
        break;
      default:
        if (event.key.length === 1) {
          const letter = event.key.toLowerCase();
          const found = options.findIndex(
            (o, i) => i > active && o.label.toLowerCase().startsWith(letter),
          );
          const wrap = options.findIndex((o) => o.label.toLowerCase().startsWith(letter));
          const next = found >= 0 ? found : wrap;
          if (next >= 0) setActive(next);
        }
    }
  };

  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu();
    }
  };

  return (
    <div ref={rootRef} className={styles.root} data-open={open ? '' : undefined}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-value={current?.code}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onButtonKey}
      >
        <Globe className={styles.globe} aria-hidden="true" />
        <span className={styles.current}>{current?.label}</span>
        <ChevronDown className={styles.chevron} aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-opt-${active}`}
          className={styles.panel}
          onKeyDown={onListKey}
        >
          {options.map((option, index) => {
            const selected = option.code === value;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: la tastiera è gestita dalla listbox (onListKey).
              <div
                key={option.code}
                id={`${id}-opt-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                lang={option.code}
                data-value={option.code}
                data-active={index === active ? '' : undefined}
                className={styles.option}
                style={{ '--i': index } as CSSProperties}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(index)}
              >
                <span className={styles.code} aria-hidden="true">
                  {option.code.toUpperCase()}
                </span>
                <span className={styles.optionLabel}>{option.label}</span>
                {selected ? <Check className={styles.check} aria-hidden="true" /> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
