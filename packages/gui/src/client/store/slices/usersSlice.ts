import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, ApiError } from "../../lib/api.js";
import type { UserGroup } from "./authSlice.js";

export interface SafeUser {
  id: number;
  username: string;
  group: UserGroup;
}

export interface UsersState {
  list: SafeUser[];
  loading: boolean;
  error: string | null;
}

const initialState: UsersState = {
  list: [],
  loading: false,
  error: null,
};

// Thunks -----------------------------------------------------------------------

export const fetchUsers = createAsyncThunk("users/fetch", async () => {
  return api.get<SafeUser[]>("/api/users");
});

export const createUser = createAsyncThunk(
  "users/create",
  async (
    payload: { username: string; password: string; group: UserGroup },
    { rejectWithValue },
  ) => {
    try {
      return await api.post<SafeUser>("/api/users", payload);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to create user";
      return rejectWithValue(message);
    }
  },
);

export const updateUser = createAsyncThunk(
  "users/update",
  async (
    payload: { id: number; username?: string; password?: string; group?: UserGroup },
    { rejectWithValue },
  ) => {
    try {
      const { id, ...body } = payload;
      return await api.put<SafeUser>(`/api/users/${id.toString()}`, body);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to update user";
      return rejectWithValue(message);
    }
  },
);

export const deleteUser = createAsyncThunk(
  "users/delete",
  async (id: number, { rejectWithValue }) => {
    try {
      await api.delete(`/api/users/${id.toString()}`);
      return id;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to delete user";
      return rejectWithValue(message);
    }
  },
);

// Slice ------------------------------------------------------------------------

const usersSlice = createSlice({
  name: "users",
  initialState,
  reducers: {
    clearUsersError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchUsers.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchUsers.fulfilled, (state, action) => {
        state.list = action.payload;
        state.loading = false;
      })
      .addCase(fetchUsers.rejected, (state) => {
        state.loading = false;
        state.error = "Failed to load users";
      });

    builder
      .addCase(createUser.fulfilled, (state, action) => {
        state.list.push(action.payload);
        state.error = null;
      })
      .addCase(createUser.rejected, (state, action) => {
        state.error = (action.payload as string | undefined) ?? "Failed to create user";
      });

    builder
      .addCase(updateUser.fulfilled, (state, action) => {
        const idx = state.list.findIndex((u) => u.id === action.payload.id);
        if (idx !== -1) state.list[idx] = action.payload;
        state.error = null;
      })
      .addCase(updateUser.rejected, (state, action) => {
        state.error = (action.payload as string | undefined) ?? "Failed to update user";
      });

    builder
      .addCase(deleteUser.fulfilled, (state, action) => {
        state.list = state.list.filter((u) => u.id !== action.payload);
        state.error = null;
      })
      .addCase(deleteUser.rejected, (state, action) => {
        state.error = (action.payload as string | undefined) ?? "Failed to delete user";
      });
  },
});

export const { clearUsersError } = usersSlice.actions;
export default usersSlice.reducer;

// Selectors --------------------------------------------------------------------
import type { RootState } from "../index.js";
export const selectUsers = (s: RootState) => s.users.list;
export const selectUsersLoading = (s: RootState) => s.users.loading;
export const selectUsersError = (s: RootState) => s.users.error;
