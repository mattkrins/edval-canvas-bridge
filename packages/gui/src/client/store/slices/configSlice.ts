import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, ApiError } from "../../lib/api.js";
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';

export interface ConfigState {
  data: EdvalToCanvasConfig | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

const initialState: ConfigState = {
  data: null,
  loading: false,
  saving: false,
  error: null,
};

// Thunks -----------------------------------------------------------------------

export const fetchConfig = createAsyncThunk<
  EdvalToCanvasConfig,
  undefined,
  { rejectValue: string }
>("config/fetch", async (_, { rejectWithValue }) => {
  try {
    return await api.get<EdvalToCanvasConfig>("/api/config");
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "Failed to load config. Please check the config file path and try again.";
    return rejectWithValue(message);
  }
});

export const saveConfig = createAsyncThunk<
  EdvalToCanvasConfig,
  EdvalToCanvasConfig,
  { rejectValue: string }
>(
  "config/save",
  async (payload, { rejectWithValue }) => {
    try {
      return await api.put("/api/config", payload);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to save config";
      return rejectWithValue(message);
    }
  },
);

// Slice ------------------------------------------------------------------------

const configSlice = createSlice({
  name: "config",
  initialState,
  reducers: {
    clearConfigError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchConfig.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchConfig.fulfilled, (state, action) => {
        state.data = action.payload;
        state.loading = false;
      })
      .addCase(fetchConfig.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? "Failed to load config";
      });

    builder
      .addCase(saveConfig.pending, (state) => {
        state.saving = true;
        state.error = null;
      })
      .addCase(saveConfig.fulfilled, (state, action) => {
        state.data = action.payload;
        state.saving = false;
      })
      .addCase(saveConfig.rejected, (state, action) => {
        state.saving = false;
        state.error = action.payload ?? "Failed to save config";
      });
  },
});

export const { clearConfigError } = configSlice.actions;
export default configSlice.reducer;

// Selectors --------------------------------------------------------------------
import type { RootState } from "../index.js";
export const selectConfig = (s: RootState) => s.config.data;
export const selectConfigLoading = (s: RootState) => s.config.loading;
export const selectConfigSaving = (s: RootState) => s.config.saving;
export const selectConfigError = (s: RootState) => s.config.error;
