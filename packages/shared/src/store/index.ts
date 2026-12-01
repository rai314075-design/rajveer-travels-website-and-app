import { configureStore } from "@reduxjs/toolkit";
import auth from "./authSlice";
import search from "./searchSlice";
import seatCart from "./seatCartSlice";
import language from "./languageSlice";

export const createAppStore = () => configureStore({ reducer: { auth, search, seatCart, language } });
export type AppStore = ReturnType<typeof createAppStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];

export * from "./authSlice";
export * from "./searchSlice";
export * from "./seatCartSlice";
export * from "./languageSlice";
