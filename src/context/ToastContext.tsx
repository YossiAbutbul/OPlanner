import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePhoneToasts } from "../hooks/usePhoneToasts";

export type ToastKind = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  // A second line under the message: what the toast is about, or what
  // happens next. A "\n" starts a new line.
  description?: string;
  // Sticky toasts never auto-dismiss — used for actionable prompts like
  // "New version available". The user must click the action or close it.
  sticky?: boolean;
  action?: ToastAction;
}

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
  description?: string;
  sticky?: boolean;
  action?: ToastAction;
}

interface ToastContextValue {
  push: (kind: ToastKind, message: string, opts?: ToastOptions) => string;
  dismiss: (id: string) => void;
  // Freeze every auto-dismiss countdown, then let each one run out the time
  // it had left. Toasts pushed while paused start counting on resume.
  pause: () => void;
  resume: () => void;
  // Sugar for the common cases.
  success: (message: string, opts?: ToastOptions) => string;
  error: (message: string, opts?: ToastOptions) => string;
  info: (message: string, opts?: ToastOptions) => string;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

// The queue lives in its own context so the API context's value never
// changes identity. Callers pass success/error/info straight into effect
// dependency arrays, and a queue change that reshaped the API would re-run
// those effects: PwaReloadPrompt would dismiss and re-push its prompt on every
// render, which is an infinite loop (React error #185).
const ToastQueueContext = createContext<Toast[]>([]);

const TOAST_TTL_MS = 4500;
// Errors stay slightly longer so the user can actually read them.
const ERROR_TTL_MS = 6000;
// Cap the visible stack so spamming an action can't bury the screen.
const MAX_TOASTS = 3;

const ttlFor = (kind: ToastKind) => (kind === "error" ? ERROR_TTL_MS : TOAST_TTL_MS);

// An auto-dismiss countdown. While paused it has no handle, only the time left.
interface Countdown {
  handle?: number;
  startedAt: number;
  remaining: number;
}

// Counter is sufficient — single tab, no SSR — and keeps ids deterministic
// under strict mode's double invocation.
let counter = 0;
const nextId = () => `toast-${++counter}`;

// Holds the toast queue that ToastList renders, with auto-dismiss timers,
// coalescing (a spammed action refreshes one toast instead of stacking) and
// a cap on the stack.
//
// On a phone, tab or installed PWA, transient toasts are dropped: they cover
// the thing just acted on, and its result is already visible. Only prompts
// that wait for an answer (sticky) get through.
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const phone = usePhoneToasts();
  // Read inside push without making the whole API identity depend on it.
  const phoneRef = useRef(phone);
  useEffect(() => { phoneRef.current = phone; }, [phone]);
  // Auto-dismiss timers by id, so coalescing/dismiss can cancel a stale one
  // instead of letting it fire against a recycled toast.
  const timers = useRef<Map<string, Countdown>>(new Map());
  const paused = useRef(false);

  const clearTimer = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id)?.handle);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback((id: string) => {
    if (!id) return;
    clearTimer(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, [clearTimer]);

  const run = useCallback((id: string, remaining: number) => {
    timers.current.set(id, {
      handle: paused.current ? undefined : window.setTimeout(() => dismiss(id), remaining),
      startedAt: performance.now(),
      remaining,
    });
  }, [dismiss]);

  const pause = useCallback(() => {
    if (paused.current) return;
    paused.current = true;
    const now = performance.now();
    timers.current.forEach((c) => {
      window.clearTimeout(c.handle);
      c.handle = undefined;
      c.remaining = Math.max(0, c.remaining - (now - c.startedAt));
    });
  }, []);

  const resume = useCallback(() => {
    if (!paused.current) return;
    paused.current = false;
    timers.current.forEach((c, id) => run(id, c.remaining));
  }, [run]);

  const push = useCallback((kind: ToastKind, message: string, opts?: ToastOptions) => {
    const sticky = !!opts?.sticky;
    if (phoneRef.current && !sticky) return "";
    const id = nextId();
    setToasts((prev) => {
      // Coalesce: an identical toast already showing is replaced.
      let next = prev.filter((t) => {
        const dup = !!t.sticky === sticky && t.kind === kind && t.message === message;
        if (dup) clearTimer(t.id);
        return !dup;
      });
      next = [...next, { id, kind, message, description: opts?.description, sticky, action: opts?.action }];
      // Past the cap, the oldest non-sticky toasts go first.
      while (next.length > MAX_TOASTS) {
        const victim = next.find((t) => !t.sticky);
        if (!victim) break;
        clearTimer(victim.id);
        next = next.filter((t) => t.id !== victim.id);
      }
      return next;
    });
    if (!sticky) run(id, ttlFor(kind));
    return id;
  }, [clearTimer, run]);

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((c) => window.clearTimeout(c.handle));
      map.clear();
    };
  }, []);

  // All of these are stable, so this is built once and never again.
  const value = useMemo<ToastContextValue>(
    () => ({
      push,
      dismiss,
      pause,
      resume,
      success: (m: string, o?: ToastOptions) => push("success", m, o),
      error: (m: string, o?: ToastOptions) => push("error", m, o),
      info: (m: string, o?: ToastOptions) => push("info", m, o),
    }),
    [push, dismiss, pause, resume]
  );

  // Dev-only debug hook: expose toast API on window so `__toast.error("x")`
  // works from the browser console. Effect-bound so the assignment doesn't
  // mutate window during render. No effect in production builds.
  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === "undefined") return;
    (window as unknown as { __toast?: ToastContextValue }).__toast = value;
  }, [value]);

  return (
    <ToastContext.Provider value={value}>
      <ToastQueueContext.Provider value={toasts}>{children}</ToastQueueContext.Provider>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
};

// What ToastList renders.
export const useToastQueue = (): Toast[] => useContext(ToastQueueContext);
