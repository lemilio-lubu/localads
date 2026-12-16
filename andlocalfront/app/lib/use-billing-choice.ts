"use client";

import { useCallback, useEffect, useState } from "react";
import { billingChoices, defaultBillingChoice, getBillingBook, type BillingBook, type BillingChoice } from "./billing-profiles-api";

type Loaded = { clientId: string; book: BillingBook; choiceId: string };
type Failure = { clientId: string; message: string };

export type BillingChoiceState = {
  book: BillingBook | null;
  choice: BillingChoice | null;
  loading: boolean;
  error: string;
  choose: (choiceId: string, book: BillingBook) => void;
  resetToDefault: () => void;
  retry: () => void;
};

export function useBillingChoice(clientId: string): BillingChoiceState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getBillingBook(clientId)
      .then((book) => {
        if (!active) return;
        setFailure(null);
        setLoaded((current) => {
          const kept = current?.clientId === clientId && billingChoices(book).some((choice) => choice.id === current.choiceId);
          return { clientId, book, choiceId: kept ? current.choiceId : defaultBillingChoice(book) };
        });
      })
      .catch((reason: unknown) => { if (active) setFailure({ clientId, message: reason instanceof Error ? reason.message : "No pudimos cargar tus datos de facturación" }); });
    return () => { active = false; };
  }, [clientId, attempt]);

  const current = loaded?.clientId === clientId ? loaded : null;
  const error = !current && failure?.clientId === clientId ? failure.message : "";
  const choice = current ? billingChoices(current.book).find((item) => item.id === current.choiceId) ?? null : null;
  const choose = useCallback((choiceId: string, book: BillingBook) => setLoaded({ clientId, book, choiceId }), [clientId]);
  const resetToDefault = useCallback(() => setLoaded((value) => value && { ...value, choiceId: defaultBillingChoice(value.book) }), []);
  const retry = useCallback(() => { setFailure(null); setAttempt((value) => value + 1); }, []);

  return { book: current?.book ?? null, choice, loading: !current && !error, error, choose, resetToDefault, retry };
}
