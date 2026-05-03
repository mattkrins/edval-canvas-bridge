import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, ApiError } from "../../lib/api.js";

export interface SettingsState {
  configpath: string | null;
  loading: boolean;
  initialized: boolean; // true after the first fetch completes (success or failure)
  error: string | null;
}

const initialState: SettingsState = {
  configpath: null,
  loading: false,
  initialized: false,
  error: null,
};

// Thunks -----------------------------------------------------------------------

export const fetchConfigPath = createAsyncThunk("settings/fetchConfigPath", async (_, { rejectWithValue }) => {
  try {
    const result = await api.get<{ configpath: string | null }>("/api/settings/configpath");
    return result.configpath;
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "Failed to fetch config path";
    return rejectWithValue(message);
  }
});

export const saveConfigPath = createAsyncThunk<
  string,
  string,
  { rejectValue: string }
>("settings/saveConfigPath", async (path, { rejectWithValue }) => {
  try {
    const result = await api.post<{ configpath: string }>("/api/settings/configpath", {
      path,
    });
    return result.configpath;
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "Failed to save config path";
    return rejectWithValue(message);
  }
});

// Slice ------------------------------------------------------------------------

const settingsSlice = createSlice({
  name: "settings",
  initialState,
  reducers: {
    clearSettingsError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchConfigPath.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchConfigPath.fulfilled, (state, action) => {
        state.configpath = action.payload;
        state.loading = false;
        state.initialized = true;
      })
      .addCase(fetchConfigPath.rejected, (state) => {
        state.loading = false;
        state.initialized = true;
        state.error = "Failed to load config path";
      });

    builder
      .addCase(saveConfigPath.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(saveConfigPath.fulfilled, (state, action) => {
        state.configpath = action.payload;
        state.loading = false;
      })
      .addCase(saveConfigPath.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? "Failed to save config path";
      });
  },
});

export const { clearSettingsError } = settingsSlice.actions;
export default settingsSlice.reducer;

// Selectors --------------------------------------------------------------------
import type { RootState } from "../index.js";
export const selectConfigPath = (s: RootState) => s.settings.configpath;
export const selectSettingsLoading = (s: RootState) => s.settings.loading;
export const selectSettingsInitialized = (s: RootState) => s.settings.initialized;
export const selectSettingsError = (s: RootState) => s.settings.error;
