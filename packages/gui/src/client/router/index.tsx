import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, useNavigate } from "react-router";
import { Center, Loader } from "@mantine/core";
import AppShellLayout from "../components/shell/AppShell.js";
import { api } from "../lib/api.js";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import {
  initAuth,
  selectAuthLoading,
  selectIsAdmin,
  selectUser,
} from "../store/slices/authSlice.js";
import {
  fetchConfigPath,
  selectConfigPath,
  selectSettingsInitialized,
  selectSettingsLoading,
} from "../store/slices/settingsSlice.js";

const SetupPage = lazy(() => import("../pages/SetupPage.js"));
const SetupConfigPathPage = lazy(() => import("../pages/SetupConfigPathPage.js"));
const LoginPage = lazy(() => import("../pages/LoginPage.js"));
const DashboardPage = lazy(() => import("../pages/DashboardPage.js"));
const SyncPage = lazy(() => import("../pages/SyncPage.js"));
const LogsPage = lazy(() => import("../pages/LogsPage.js"));
const BackupsPage = lazy(() => import("../pages/BackupsPage.js"));
const HelpPage = lazy(() => import("../pages/HelpPage.js"));
const UsersPage = lazy(() => import("../pages/UsersPage.js"));
const ConfigPage = lazy(() => import("../pages/ConfigPage.js"));
const SettingsPage = lazy(() => import("../pages/SettingsPage.js"));

function RootLayout() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const user = useAppSelector(selectUser);
  const authLoading = useAppSelector(selectAuthLoading);

  useEffect(() => {
    void dispatch(initAuth());
  }, [dispatch]);

  useEffect(() => {
    if (user && !authLoading) {
      void dispatch(fetchConfigPath());
    }
  }, [user, authLoading, dispatch]);

  useEffect(() => {
    if (authLoading) return;

    void api
      .get<{ usersExist: boolean }>("/api/setup/status")
      .then(({ usersExist }) => {
        if (!usersExist) {
          void navigate("/setup", { replace: true });
        } else if (!user) {
          void navigate("/login", { replace: true });
        }
      });
  }, [authLoading, user, navigate]);

  if (authLoading) {
    return <RouteFallback />;
  }

  return <Outlet />;
}

function ProtectedLayout() {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const authLoading = useAppSelector(selectAuthLoading);
  const configpath = useAppSelector(selectConfigPath);
  const settingsLoading = useAppSelector(selectSettingsLoading);
  const settingsInitialized = useAppSelector(selectSettingsInitialized);

  useEffect(() => {
    if (user && !authLoading && !settingsInitialized && !settingsLoading) {
      void dispatch(fetchConfigPath());
    }
  }, [user, authLoading, settingsInitialized, settingsLoading, dispatch]);

  if (authLoading || !settingsInitialized) {
    return <RouteFallback />;
  }

  if (!user) return <Navigate to="/login" replace />;
  if (!configpath) return <Navigate to="/setup-configpath" replace />;

  return (
    <AppShellLayout>
      <Outlet />
    </AppShellLayout>
  );
}

function AdminLayout() {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const loading = useAppSelector(selectAuthLoading);
  const isAdmin = useAppSelector(selectIsAdmin);
  const settingsLoading = useAppSelector(selectSettingsLoading);
  const settingsInitialized = useAppSelector(selectSettingsInitialized);
  const configpath = useAppSelector(selectConfigPath);

  useEffect(() => {
    if (user && !loading && !settingsInitialized && !settingsLoading) {
      void dispatch(fetchConfigPath());
    }
  }, [user, loading, settingsInitialized, settingsLoading, dispatch]);

  if (loading || !settingsInitialized) {
    return <RouteFallback />;
  }

  if (!user) return <Navigate to="/login" replace />;
  if (!configpath) return <Navigate to="/setup-configpath" replace />;
  if (!isAdmin) return <Navigate to="/home" replace />;

  return (
    <AppShellLayout>
      <Outlet />
    </AppShellLayout>
  );
}

function RouteFallback() {
  return (
    <Center h="100vh">
      <Loader />
    </Center>
  );
}

function withSuspense(element: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{element}</Suspense>;
}

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      { path: "/setup", element: withSuspense(<SetupPage />) },
      { path: "/setup-configpath", element: withSuspense(<SetupConfigPathPage />) },
      { path: "/login", element: withSuspense(<LoginPage />) },
      {
        element: <ProtectedLayout />,
        children: [
          { path: "/home", element: withSuspense(<DashboardPage />) },
          { path: "/sync", element: withSuspense(<SyncPage />) },
          { path: "/logs", element: withSuspense(<LogsPage />) },
          { path: "/backups", element: withSuspense(<BackupsPage />) },
          { path: "/help", element: withSuspense(<HelpPage />) },
        ],
      },
      {
        element: <AdminLayout />,
        children: [
          { path: "/users", element: withSuspense(<UsersPage />) },
          { path: "/sync-config", element: withSuspense(<ConfigPage />) },
          { path: "/settings", element: withSuspense(<SettingsPage />) },
        ],
      },
      { path: "*", element: <Navigate to="/home" replace /> },
    ],
  },
]);
