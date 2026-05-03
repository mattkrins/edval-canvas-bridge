import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, ApiError } from "../../lib/api.js";

export type UserGroup = "admin" | "standard";

export interface AuthUser {
  id: number;
  username: string;
  group: UserGroup;
}

export interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
}

const initialState: AuthState = {
  user: null,
  loading: true, // true on startup until initAuth resolves
  error: null,
};

// Thunks -----------------------------------------------------------------------

export const initAuth = createAsyncThunk("auth/init", async () => {
  return api.get<AuthUser>("/api/auth/me");
});

export const login = createAsyncThunk(
  "auth/login",
  async (
    { username, password }: { username: string; password: string },
    { rejectWithValue },
  ) => {
    try {
      const data = await api.post<{ user: AuthUser }>("/api/auth/login", {
        username,
        password,
      });
      return data.user;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Login failed";
      return rejectWithValue(message);
    }
  },
);

export const logout = createAsyncThunk("auth/logout", async () => {
  await api.post("/api/auth/logout");
});

export const register = createAsyncThunk(
  "auth/register",
  async (
    { username, password }: { username: string; password: string },
    { rejectWithValue },
  ) => {
    try {
      const data = await api.post<{ user: AuthUser }>("/api/auth/register", {
        username,
        password,
      });
      return data.user;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Registration failed";
      return rejectWithValue(message);
    }
  },
);

// Slice ------------------------------------------------------------------------

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // initAuth
    builder
      .addCase(initAuth.pending, (state) => {
        state.loading = true;
      })
      .addCase(initAuth.fulfilled, (state, action) => {
        state.user = action.payload;
        state.loading = false;
        state.error = null;
      })
      .addCase(initAuth.rejected, (state) => {
        state.user = null;
        state.loading = false;
      });

    // login
    builder
      .addCase(login.fulfilled, (state, action) => {
        state.user = action.payload;
        state.error = null;
      })
      .addCase(login.rejected, (state, action) => {
        state.error = (action.payload as string | undefined) ?? "Login failed";
      });

    // logout
    builder.addCase(logout.fulfilled, (state) => {
      state.user = null;
      state.error = null;
    });

    // register
    builder
      .addCase(register.fulfilled, (state, action) => {
        state.user = action.payload;
        state.error = null;
      })
      .addCase(register.rejected, (state, action) => {
        state.error = (action.payload as string | undefined) ?? "Registration failed";
      });
  },
});

export const { clearAuthError } = authSlice.actions;
export default authSlice.reducer;

// Selectors --------------------------------------------------------------------
import type { RootState } from "../index.js";
export const selectUser = (s: RootState) => s.auth.user;
export const selectAuthLoading = (s: RootState) => s.auth.loading;
export const selectAuthError = (s: RootState) => s.auth.error;
export const selectIsAdmin = (s: RootState) => s.auth.user?.group === "admin";
