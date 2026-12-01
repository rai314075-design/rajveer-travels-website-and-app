import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface SearchFilters {
  source: string;
  destination: string;
  date: string;
}

const searchSlice = createSlice({
  name: "search",
  initialState: { filters: { source: "", destination: "", date: "" } as SearchFilters, selectedTripId: null as string | null },
  reducers: {
    setFilters: (state, action: PayloadAction<Partial<SearchFilters>>) => {
      Object.assign(state.filters, action.payload);
    },
    clearFilters: (state) => {
      state.filters = { source: "", destination: "", date: "" };
    },
    setSelectedTrip: (state, action: PayloadAction<string | null>) => {
      state.selectedTripId = action.payload;
    },
  },
});

export const { setFilters, clearFilters, setSelectedTrip } = searchSlice.actions;
export default searchSlice.reducer;
