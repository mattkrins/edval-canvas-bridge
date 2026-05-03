import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { api } from "../../lib/api.js";
import type { RootState } from "../index.js";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface LogRun {
  id: string;
  startedAt: number;
  size: number;
  status: "success" | "warning" | "error" | "empty" | "in_progress" | "unknown";
  error?: string;
}

export interface LogEntry {
  time: number;
  level: number;
  msg: string;
  pid?: number;
  hostname?: string;
  [key: string]: unknown;
}

export interface LogsState {
  runs: LogRun[];
  runsLoading: boolean;
  runsError: string | null;
  selectedRunId: string | null;
  entries: LogEntry[];
  entriesTotal: number;
  entriesLoading: boolean;
  entriesError: string | null;
  entriesOffset: number;
  levelFilter: number | null;
  searchFilter: string;
}

// ── Thunks ─────────────────────────────────────────────────────────────────────

export const fetchLogRuns = createAsyncThunk("logs/fetchRuns", async () => {
  return await api.get<LogRun[]>("/api/logs");
});

export const fetchLogEntries = createAsyncThunk(
  "logs/fetchEntries",
  async ({
    id,
    offset = 0,
    limit = 200,
    level,
    search,
  }: {
    id: string;
    offset?: number;
    limit?: number;
    level?: number | null;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    params.set("offset", String(offset));
    params.set("limit", String(limit));
    if (level !== null && level !== undefined) params.set("level", String(level));
    if (search) params.set("search", search);
    const qs = params.toString();
    return await api.get<{ total: number; entries: LogEntry[] }>(
      `/api/logs/${id}?${qs}`
    );
  }
);

// ── Slice ──────────────────────────────────────────────────────────────────────

const initialState: LogsState = {
  runs: [],
  runsLoading: false,
  runsError: null,
  selectedRunId: null,
  entries: [],
  entriesTotal: 0,
  entriesLoading: false,
  entriesError: null,
  entriesOffset: 0,
  levelFilter: null,
  searchFilter: "",
};

const logsSlice = createSlice({
  name: "logs",
  initialState,
  reducers: {
    selectRun(state, action: PayloadAction<string | null>) {
      state.selectedRunId = action.payload;
      state.entries = [];
      state.entriesTotal = 0;
      state.entriesOffset = 0;
    },
    setLevelFilter(state, action: PayloadAction<number | null>) {
      state.levelFilter = action.payload;
      state.entriesOffset = 0;
    },
    setSearchFilter(state, action: PayloadAction<string>) {
      state.searchFilter = action.payload;
      state.entriesOffset = 0;
    },
    setEntriesOffset(state, action: PayloadAction<number>) {
      state.entriesOffset = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchLogRuns.pending, (state) => {
        state.runsLoading = true;
        state.runsError = null;
      })
      .addCase(fetchLogRuns.fulfilled, (state, action) => {
        state.runsLoading = false;
        state.runs = action.payload;
      })
      .addCase(fetchLogRuns.rejected, (state, action) => {
        state.runsLoading = false;
        state.runsError = action.error.message ?? "Failed to load logs";
      })
      .addCase(fetchLogEntries.pending, (state) => {
        state.entriesLoading = true;
        state.entriesError = null;
      })
      .addCase(fetchLogEntries.fulfilled, (state, action) => {
        state.entriesLoading = false;
        state.entries = action.payload.entries;
        state.entriesTotal = action.payload.total;
      })
      .addCase(fetchLogEntries.rejected, (state, action) => {
        state.entriesLoading = false;
        state.entriesError = action.error.message ?? "Failed to load entries";
      });
  },
});

export const { selectRun, setLevelFilter, setSearchFilter, setEntriesOffset } =
  logsSlice.actions;
export default logsSlice.reducer;

// ── Selectors ──────────────────────────────────────────────────────────────────

export const selectLogRuns = (s: RootState) => s.logs.runs;
export const selectLogRunsLoading = (s: RootState) => s.logs.runsLoading;
export const selectLogRunsError = (s: RootState) => s.logs.runsError;
export const selectSelectedRunId = (s: RootState) => s.logs.selectedRunId;
export const selectLogEntries = (s: RootState) => s.logs.entries;
export const selectLogEntriesTotal = (s: RootState) => s.logs.entriesTotal;
export const selectLogEntriesLoading = (s: RootState) => s.logs.entriesLoading;
export const selectLogEntriesError = (s: RootState) => s.logs.entriesError;
export const selectEntriesOffset = (s: RootState) => s.logs.entriesOffset;
export const selectLevelFilter = (s: RootState) => s.logs.levelFilter;
export const selectSearchFilter = (s: RootState) => s.logs.searchFilter;
