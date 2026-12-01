import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

const languageSlice = createSlice({
  name: "language",
  initialState: { value: "ENGLISH" as "ENGLISH" | "HINDI" },
  reducers: {
    setLanguage: (state, action: PayloadAction<"ENGLISH" | "HINDI">) => {
      state.value = action.payload;
    },
  },
});

export const { setLanguage } = languageSlice.actions;
export default languageSlice.reducer;
