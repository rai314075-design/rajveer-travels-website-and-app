"use client";

import { useState } from "react";
import { Provider } from "react-redux";
import { createAppStore } from "@rajveer/shared";

export default function ReduxProvider({ children }: { children: JSX.Element }) {
  const [store] = useState(createAppStore);
  return <Provider store={store}>{children}</Provider>;
}
