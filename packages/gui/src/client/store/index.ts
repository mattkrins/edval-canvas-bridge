import { configureStore } from "@reduxjs/toolkit";
import authReducer from "./slices/authSlice.js";
import usersReducer from "./slices/usersSlice.js";
import configReducer from "./slices/configSlice.js";
import settingsReducer from "./slices/settingsSlice.js";
import syncReducer from "./slices/syncSlice.js";
import logsReducer from "./slices/logsSlice.js";
import backupsReducer from "./slices/backupsSlice.js";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    users: usersReducer,
    config: configReducer,
    settings: settingsReducer,
    sync: syncReducer,
    logs: logsReducer,
    backups: backupsReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
