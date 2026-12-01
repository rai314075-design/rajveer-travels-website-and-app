import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

interface SeatCartState {
  tripId: string | null;
  seatTemplateIds: string[];
}

const initialState: SeatCartState = { tripId: null, seatTemplateIds: [] };

const seatCartSlice = createSlice({
  name: "seatCart",
  initialState,
  reducers: {
    setSeatCart: (state, action: PayloadAction<{ tripId: string; seatTemplateIds: string[] }>) => {
      state.tripId = action.payload.tripId;
      state.seatTemplateIds = action.payload.seatTemplateIds;
    },
    toggleSeat: (state, action: PayloadAction<{ tripId: string; seatTemplateId: string }>) => {
      if (state.tripId !== action.payload.tripId) {
        state.tripId = action.payload.tripId;
        state.seatTemplateIds = [];
      }
      const index = state.seatTemplateIds.indexOf(action.payload.seatTemplateId);
      if (index >= 0) state.seatTemplateIds.splice(index, 1);
      else state.seatTemplateIds.push(action.payload.seatTemplateId);
    },
    clearSeatCart: (state) => {
      state.tripId = null;
      state.seatTemplateIds = [];
    },
  },
});

export const { setSeatCart, toggleSeat, clearSeatCart } = seatCartSlice.actions;
export default seatCartSlice.reducer;
