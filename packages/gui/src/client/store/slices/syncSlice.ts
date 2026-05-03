import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { api, ApiError } from "../../lib/api.js";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface ResourceDiffCount {
  total: number;
  new: number;
}

export interface DiffSummary {
  users: ResourceDiffCount;
  courses: ResourceDiffCount;
  sections: ResourceDiffCount;
  enrollments: ResourceDiffCount;
}

export interface SyncOptions {
  users?: boolean;
  courses?: boolean;
  sections?: boolean;
  enrollments?: boolean;
  all?: boolean;
  conclude?: boolean;
  batch?: boolean;
  override?: boolean;
  batch_term?: string;
  filter_scope?: "staff" | "student" | "course" | "section";
  filter_value?: string;
  config?: string;
}

export interface SyncStatusResponse {
  inProgress: boolean;
  phase: string;
  progress: number;
  elapsedSeconds: number;
  configPath?: string | null;
  error?: string;
  detail?: string;
  jobProgress?: number;
  nextRunAt?: number | null;
  lastScheduledSyncAt?: number | null;
}

export interface DiffUser {
  user_id: string; login_id: string; first_name: string; last_name: string;
  email: string; status: string; integration_id: string; declared_user_type: string;
}
export interface DiffCourse {
  course_id: string; short_name: string; long_name: string;
  status: string; account_id: string; term_id: string;
}
export interface DiffSection {
  section_id: string; course_id: string; name: string;
  status: string; start_date: string; end_date: string;
}
export interface DiffEnrollment {
  course_id: string; user_id: string; role: string;
  section_id: string; status: string; notify: string;
}
export interface DiffRecords {
  users: DiffUser[];
  courses: DiffCourse[];
  sections: DiffSection[];
  enrollments: DiffEnrollment[];
}

export interface SisImportError {
  sis_import_id: number;
  file: string;
  message: string;
  row_info: string;
  row: number;
}

export interface LastSyncResult {
  success: boolean;
  resourcesProcessed: string[];
  errorCount: number;
  completedAt: string;
  error?: string;
  sisErrors?: SisImportError[];
}

export interface SyncInputFile {
  key: 'ST_8827' | 'SF_8827' | 'edvalJson';
  label: string;
  path: string;
  exists: boolean;
  mtime: number | null;
  size: number | null;
  modifiedSinceLastSync: boolean;
}

export interface SyncInputsResponse {
  files: SyncInputFile[];
  lastSyncAt: number | null;
}

interface StartSyncResponse {
  status?: 'pending_review';
  diff?: DiffSummary;
  records?: DiffRecords;
  success?: boolean;
  message?: string;
  results?: {
    resourcesProcessed: string[];
    errorCount: number;
    errors?: SisImportError[];
  };
  error?: string;
}

export interface SyncState {
  status: SyncStatusResponse | null;
  statusLoading: boolean;
  lastResult: LastSyncResult | null;
  available: boolean;
  availableLoading: boolean;
  startingSync: boolean;
  startError: string | null;
  syncUrl: string;
  syncUrlLoading: boolean;
  syncUrlSaving: boolean;
  pendingReview: boolean;
  pendingDiff: DiffSummary | null;
  pendingDiffRecords: DiffRecords | null;
  confirming: boolean;
  inputs: SyncInputsResponse | null;
  inputsLoading: boolean;
}

const initialState: SyncState = {
  status: null,
  statusLoading: false,
  lastResult: null,
  available: false,
  availableLoading: false,
  startingSync: false,
  startError: null,
  syncUrl: "http://localhost:3827",
  syncUrlLoading: false,
  syncUrlSaving: false,
  pendingReview: false,
  pendingDiff: null,
  pendingDiffRecords: null,
  confirming: false,
  inputs: null,
  inputsLoading: false,
};

// ── Thunks ─────────────────────────────────────────────────────────────────────

export const fetchSyncStatus = createAsyncThunk<SyncStatusResponse, undefined, { rejectValue: string }>(
  "sync/fetchStatus",
  async (_, { rejectWithValue }) => {
    try {
      return await api.get<SyncStatusResponse>("/api/sync/status");
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to fetch sync status");
    }
  },
);

export const fetchSyncHealth = createAsyncThunk<boolean, undefined, { rejectValue: string }>(
  "sync/fetchHealth",
  async (_, { rejectWithValue }) => {
    try {
      const result = await api.get<{ available: boolean }>("/api/sync/health");
      return result.available;
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to fetch sync health");
    }
  },
);

export const fetchSyncInputs = createAsyncThunk<SyncInputsResponse, undefined, { rejectValue: string }>(
  "sync/fetchInputs",
  async (_, { rejectWithValue }) => {
    try {
      return await api.get<SyncInputsResponse>("/api/sync/inputs");
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to fetch sync inputs");
    }
  },
);

export const startSync = createAsyncThunk<StartSyncResponse, SyncOptions, { rejectValue: string }>(
  "sync/start",
  async (options, { rejectWithValue }) => {
    try {
      return await api.post<StartSyncResponse>("/api/sync", options);
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to start sync");
    }
  },
);

export const fetchSyncUrl = createAsyncThunk<string, undefined, { rejectValue: string }>(
  "sync/fetchUrl",
  async (_, { rejectWithValue }) => {
    try {
      const result = await api.get<{ url: string }>("/api/sync/url");
      return result.url;
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to fetch sync URL");
    }
  },
);

export const saveSyncUrl = createAsyncThunk<string, string, { rejectValue: string }>(
  "sync/saveUrl",
  async (url, { rejectWithValue }) => {
    try {
      const result: { url: string } = await api.put("/api/sync/url", { url });
      return result.url;
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to save sync URL");
    }
  },
);

export const confirmSync = createAsyncThunk<StartSyncResponse, undefined, { rejectValue: string }>(
  "sync/confirm",
  async (_, { rejectWithValue }) => {
    try {
      return await api.post<StartSyncResponse>("/api/sync/confirm", {});
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to confirm sync");
    }
  },
);

export const cancelSync = createAsyncThunk<undefined, undefined, { rejectValue: string }>(
  "sync/cancel",
  async (_, { rejectWithValue }) => {
    try {
      await api.post("/api/sync/cancel", {});
      return undefined;
    } catch (err) {
      return rejectWithValue(err instanceof ApiError ? err.message : "Failed to cancel sync");
    }
  },
);

// ── Slice ──────────────────────────────────────────────────────────────────────

const syncSlice = createSlice({
  name: "sync",
  initialState,
  reducers: {
    clearStartError(state) {
      state.startError = null;
    },
    setStartError(state, action: PayloadAction<string>) {
      state.startError = action.payload;
    },
    setLastResult(state, action: PayloadAction<LastSyncResult>) {
      state.lastResult = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSyncStatus.pending, (state) => { state.statusLoading = true; })
      .addCase(fetchSyncStatus.fulfilled, (state, action) => {
        state.status = action.payload;
        state.statusLoading = false;
        state.available = action.payload.phase !== "unavailable";
        // Re-surface the review panel if the server is still waiting (e.g. after page refresh)
        if (action.payload.phase === "pending_review" && !state.pendingReview) {
          state.pendingReview = true;
        }
      })
      .addCase(fetchSyncStatus.rejected, (state) => { state.statusLoading = false; });

    builder
      .addCase(fetchSyncHealth.pending, (state) => { state.availableLoading = true; })
      .addCase(fetchSyncHealth.fulfilled, (state, action) => {
        state.available = action.payload;
        state.availableLoading = false;
      })
      .addCase(fetchSyncHealth.rejected, (state) => {
        state.available = false;
        state.availableLoading = false;
      });

    builder
      .addCase(fetchSyncInputs.pending, (state) => { state.inputsLoading = true; })
      .addCase(fetchSyncInputs.fulfilled, (state, action) => {
        state.inputs = action.payload;
        state.inputsLoading = false;
      })
      .addCase(fetchSyncInputs.rejected, (state) => { state.inputsLoading = false; });

    builder
      .addCase(startSync.pending, (state) => {
        state.startingSync = true;
        state.startError = null;
      })
      .addCase(startSync.fulfilled, (state, action) => {
        state.startingSync = false;
        if (action.payload.status === "pending_review") {
          state.pendingReview = true;
          state.pendingDiff = action.payload.diff ?? null;
          state.pendingDiffRecords = action.payload.records ?? null;
        } else {
          state.lastResult = {
            success: action.payload.success ?? false,
            resourcesProcessed: action.payload.results?.resourcesProcessed ?? [],
            errorCount: action.payload.results?.errorCount ?? 0,
            completedAt: new Date().toISOString(),
            sisErrors: action.payload.results?.errors,
          };
        }
      })
      .addCase(startSync.rejected, (state, action) => {
        state.startingSync = false;
        state.startError = action.payload ?? "Sync failed";
        state.lastResult = {
          success: false,
          resourcesProcessed: [],
          errorCount: 0,
          completedAt: new Date().toISOString(),
          error: action.payload ?? "Sync failed",
        };
      });

    builder
      .addCase(confirmSync.pending, (state) => {
        state.confirming = true;
        state.startingSync = true;
        state.startError = null;
      })
      .addCase(confirmSync.fulfilled, (state, action) => {
        state.confirming = false;
        state.startingSync = false;
        state.pendingReview = false;
        state.pendingDiff = null;
        state.pendingDiffRecords = null;
        state.lastResult = {
          success: action.payload.success ?? false,
          resourcesProcessed: action.payload.results?.resourcesProcessed ?? [],
          errorCount: action.payload.results?.errorCount ?? 0,
          completedAt: new Date().toISOString(),
          sisErrors: action.payload.results?.errors,
        };
      })
      .addCase(confirmSync.rejected, (state, action) => {
        state.confirming = false;
        state.startingSync = false;
        state.startError = action.payload ?? "Failed to confirm sync";
      });

    builder
      .addCase(cancelSync.fulfilled, (state) => {
        state.pendingReview = false;
        state.pendingDiff = null;
        state.pendingDiffRecords = null;
        state.startingSync = false;
        state.confirming = false;
      });

    builder
      .addCase(fetchSyncUrl.pending, (state) => { state.syncUrlLoading = true; })
      .addCase(fetchSyncUrl.fulfilled, (state, action) => {
        state.syncUrl = action.payload;
        state.syncUrlLoading = false;
      })
      .addCase(fetchSyncUrl.rejected, (state) => { state.syncUrlLoading = false; });

    builder
      .addCase(saveSyncUrl.pending, (state) => { state.syncUrlSaving = true; })
      .addCase(saveSyncUrl.fulfilled, (state, action) => {
        state.syncUrl = action.payload;
        state.syncUrlSaving = false;
      })
      .addCase(saveSyncUrl.rejected, (state) => { state.syncUrlSaving = false; });
  },
});

export const { clearStartError, setLastResult, setStartError } = syncSlice.actions;
export default syncSlice.reducer;

// ── Selectors ──────────────────────────────────────────────────────────────────

import type { RootState } from "../index.js";
export const selectSyncStatus = (s: RootState) => s.sync.status;
export const selectSyncStatusLoading = (s: RootState) => s.sync.statusLoading;
export const selectLastResult = (s: RootState) => s.sync.lastResult;
export const selectSyncAvailable = (s: RootState) => s.sync.available;
export const selectSyncAvailableLoading = (s: RootState) => s.sync.availableLoading;
export const selectStartingSync = (s: RootState) => s.sync.startingSync;
export const selectStartError = (s: RootState) => s.sync.startError;
export const selectSyncUrl = (s: RootState) => s.sync.syncUrl;
export const selectSyncUrlLoading = (s: RootState) => s.sync.syncUrlLoading;
export const selectSyncUrlSaving = (s: RootState) => s.sync.syncUrlSaving;
export const selectPendingReview = (s: RootState) => s.sync.pendingReview;
export const selectPendingDiff = (s: RootState) => s.sync.pendingDiff;
export const selectPendingDiffRecords = (s: RootState) => s.sync.pendingDiffRecords;
export const selectConfirming = (s: RootState) => s.sync.confirming;
export const selectSyncInputs = (s: RootState) => s.sync.inputs;
export const selectSyncInputsLoading = (s: RootState) => s.sync.inputsLoading;
