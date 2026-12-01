"use client";

import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setLanguage } from "@rajveer/shared";
import type { RootState } from "@rajveer/shared";

export type Language = "ENGLISH" | "HINDI";

export function LanguageProvider({ initialLanguage, children }: { initialLanguage: Language; children: React.ReactNode }) {
  const dispatch = useDispatch();
  const language = useSelector((state: RootState) => state.language.value);
  useEffect(() => {
    dispatch(setLanguage(initialLanguage));
  }, [dispatch, initialLanguage]);
  return <>{children}</>;
}

export default LanguageProvider;

export function useLanguage() {
  const dispatch = useDispatch();
  const language = useSelector((state: RootState) => state.language.value);
  return {
    language,
    hindi: language === "HINDI",
    setLanguage: (nextLanguage: Language) => dispatch(setLanguage(nextLanguage)),
  };
}
