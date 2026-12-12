import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  address?: string | null;
  language?: "ENGLISH" | "HINDI";
  phoneVerified?: boolean;
  emailVerified?: boolean;
  role?: "USER" | "ADMIN" | "CONDUCTOR" | "SUPER_ADMIN";
}

interface AuthState {
  user: AuthUser | null;
  ready: boolean;
}

const initialState: AuthState = { user: null, ready: false };

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setUser: (state, action: PayloadAction<AuthUser | null>) => {
      state.user = action.payload;
    },
    setReady: (state, action: PayloadAction<boolean>) => {
      state.ready = action.payload;
    },
    clearAuth: (state) => {
      state.user = null;
    },
  },
});

export const { setUser, setReady, clearAuth } = authSlice.actions;
export default authSlice.reducer;
