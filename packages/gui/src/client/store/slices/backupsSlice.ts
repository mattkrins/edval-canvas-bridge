import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api } from "../../lib/api.js";
import type { RootState } from "../index.js";

export interface BackupItem {
  id: string;
  createdAt: number;
  size: number;
}

export interface BackupsResponse {
  path: string;
  retentionDays: number | null;
  items: BackupItem[];
}

export interface BackupsState {
  path: string;
  retentionDays: number | null;
  items: BackupItem[];
  loading: boolean;
  error: string | null;
}

export const fetchBackups = createAsyncThunk("backups/fetch", async () => {
  return await api.get<BackupsResponse>("/api/backups");
});

const initialState: BackupsState = {
  path: "",
  retentionDays: null,
  items: [],
  loading: false,
  error: null,
};

const slice = createSlice({
  name: "backups",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchBackups.pending, (s) => { s.loading = true; s.error = null; })
      .addCase(fetchBackups.fulfilled, (s, a) => {
        s.loading = false;
        s.path = a.payload.path;
        s.retentionDays = a.payload.retentionDays;
        s.items = a.payload.items;
      })
      .addCase(fetchBackups.rejected, (s, a) => {
        s.loading = false;
        s.error = a.error.message ?? "Failed to load backups";
      });
  },
});

export default slice.reducer;
export const selectBackups = (state: RootState) => state.backups.items;
export const selectBackupsPath = (state: RootState) => state.backups.path;
export const selectBackupsRetention = (state: RootState) => state.backups.retentionDays;
export const selectBackupsLoading = (state: RootState) => state.backups.loading;
export const selectBackupsError = (state: RootState) => state.backups.error;
