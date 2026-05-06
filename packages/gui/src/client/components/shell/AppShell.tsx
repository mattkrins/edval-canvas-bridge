import type { ComponentType, ReactNode, RefAttributes } from "react";
import React, { useEffect } from "react";
import {
  AppShell,
  Badge,
  Burger,
  Group,
  NavLink,
  Text,
  Button,
  Stack,
  Divider,
  Box,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconAdjustments,
  IconArchive,
  IconFileText,
  IconHelpCircle,
  IconHome,
  IconRefresh,
  IconSettings,
  IconUsers,
} from "@tabler/icons-react";
import type { IconProps } from "@tabler/icons-react";
import { useLocation, useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from "../../store/hooks.js";
import { logout, selectUser, selectIsAdmin } from "../../store/slices/authSlice.js";
import ServiceStatus from "./ServiceStatus.js";
import VersionChecker from "./VersionChecker.js";
import { fetchSyncHealth, fetchSyncStatus } from "../../store/slices/syncSlice.js";

interface Props {
  children: ReactNode;
}

interface NavItem {
  label: string;
  path: string;
  icon: ComponentType<IconProps & RefAttributes<SVGSVGElement>>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", path: "/home", icon: IconHome },
  { label: "Sync", path: "/sync", icon: IconRefresh },
  { label: "Logs", path: "/logs", icon: IconFileText },
  { label: "Backups", path: "/backups", icon: IconArchive },
  { label: "Help", path: "/help", icon: IconHelpCircle },
  { label: "Users", path: "/users", icon: IconUsers, adminOnly: true },
  { label: "Sync Config", path: "/sync-config", icon: IconSettings, adminOnly: true },
  { label: "Settings", path: "/settings", icon: IconAdjustments, adminOnly: true },
];

export default function AppShellLayout({ children }: Props) {
  const [opened, { toggle }] = useDisclosure();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const isAdmin = useAppSelector(selectIsAdmin);

  useEffect(() => {
    void dispatch(fetchSyncHealth());
    void dispatch(fetchSyncStatus());
  }, [dispatch]);

  const handleLogout = () => {
    void dispatch(logout()).then(() => {
      void navigate("/login");
    });
  };

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 220, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header
        style={{
          background: "linear-gradient(to right, #0d1b2a, #1a3055)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" color="white" />
            <img src="/logo.png" alt="Edval Canvas Bridge logo" style={{ height: 34, width: "auto" }} />
            <Text fw={700} size="lg" className="brand-gradient">Edval Canvas Bridge</Text>
            {import.meta.env.DEV && (
              <Badge variant="light" color="orange" size="sm">DEV</Badge>
            )}
          </Group>
          <Group gap="xs">
            <Text size="sm" c="rgba(255,255,255,0.6)">{user?.username}</Text>
            <Button variant="subtle" size="xs" onClick={handleLogout} c="rgba(255,255,255,0.8)" style={{ '--button-hover-color': 'white' } as React.CSSProperties}>
              Logout
            </Button>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar
        p="xs"
        style={{
          display: "flex",
          flexDirection: "column",
          background: "linear-gradient(to right, #0d1b2a, #1a3055)",
          borderRight: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <Stack gap={4} style={{ flex: 1 }}>
          {NAV_ITEMS.map(({ label, path, icon: Icon, adminOnly }) => {
            if (adminOnly === true && !isAdmin) return null;
            return (
              <NavLink
                key={path}
                label={label}
                leftSection={<Icon size={18} />}
                active={location.pathname === path}
                onClick={() => { void navigate(path); }}
                c={location.pathname === path ? "white" : "rgba(255,255,255,0.7)"}
                style={{
                  backgroundColor: location.pathname === path ? "rgba(255,255,255,0.12)" : "transparent",
                }}
                onMouseEnter={(e) => {
                  if (location.pathname !== path) {
                    (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255,255,255,0.08)";
                  }
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.backgroundColor = location.pathname === path ? "rgba(255,255,255,0.12)" : "transparent";
                }}
              />
            );
          })}
        </Stack>
        <Box>
          <Divider my="xs" style={{ borderColor: "rgba(255,255,255,0.15)" }} />
          <Stack gap="xs">
            <ServiceStatus />
            <VersionChecker />
          </Stack>
        </Box>
      </AppShell.Navbar>

      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}
