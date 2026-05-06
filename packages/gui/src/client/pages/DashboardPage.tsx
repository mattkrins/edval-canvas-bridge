import { useEffect, useRef } from "react";
import {
  Title, Text, Paper, Stack, Badge, Group, Button,
  Progress, SimpleGrid, ThemeIcon, Divider, Alert,
} from "@mantine/core";
import {
  IconLayoutDashboard, IconRefresh, IconCircleCheck, IconClock,
  IconAlertCircle, IconX, IconPlugConnected, IconPlugConnectedX,
  IconUsers, IconSchool, IconAlertTriangle, IconCalendarTime,
  IconFileText, IconFileX,
} from "@tabler/icons-react";
import { useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { selectUser } from "../store/slices/authSlice.js";
import {
  fetchSyncStatus, fetchSyncHealth, fetchSyncInputs,
  selectSyncStatus, selectLastResult, selectSyncAvailable,
  selectStartingSync, selectPendingReview, selectSyncInputs,
} from "../store/slices/syncSlice.js";
import { phaseColor, phaseLabel } from "../lib/syncPhases.js";

const ACTIVE_PHASES = new Set(["initializing", "exporting", "loading", "processing", "uploading"]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${String(diffMin)} minute${diffMin !== 1 ? "s" : ""} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${String(diffHr)} hour${diffHr !== 1 ? "s" : ""} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${String(diffDay)} day${diffDay !== 1 ? "s" : ""} ago`;
}

function formatNextRun(ts: number | null | undefined): string {
  if (ts == null) return "Not scheduled";
  const d = new Date(ts);
  const diffMs = ts - Date.now();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "Any moment";
  if (diffMin < 60) return `in ${String(diffMin)} minute${diffMin !== 1 ? "s" : ""}`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `in ${String(diffHr)} hour${diffHr !== 1 ? "s" : ""}`;
  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const isToday = d.toDateString() === new Date().toDateString();
  const isTomorrow = d.toDateString() === new Date(Date.now() + 86_400_000).toDateString();
  if (isToday) return `Today at ${timeStr}`;
  if (isTomorrow) return `Tomorrow at ${timeStr}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${timeStr}`;
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const user = useAppSelector(selectUser);
  const status = useAppSelector(selectSyncStatus);
  const lastResult = useAppSelector(selectLastResult);
  const available = useAppSelector(selectSyncAvailable);
  const startingSync = useAppSelector(selectStartingSync);
  const pendingReview = useAppSelector(selectPendingReview);
  const inputs = useAppSelector(selectSyncInputs);

  const currentPhase = status?.phase ?? "idle";
  const isSyncing = ACTIVE_PHASES.has(currentPhase) || startingSync;

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    void dispatch(fetchSyncHealth());
    void dispatch(fetchSyncStatus());
    void dispatch(fetchSyncInputs());

    // Slow background poll — keeps Next Run tile and schedule info current
    intervalRef.current = setInterval(() => {
      void dispatch(fetchSyncStatus());
      void dispatch(fetchSyncInputs());
    }, 30_000);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [dispatch]);

  return (
    <Stack gap="lg">

      {/* ── Header ── */}
      <Group justify="space-between" align="center">
        <Group gap="sm">
          <ThemeIcon color="blue" variant="light" size="lg" radius="md">
            <IconLayoutDashboard size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Dashboard</Title>
            <Text size="sm" c="dimmed">
              Service health, source files, and sync status at a glance.
            </Text>
          </Stack>
        </Group>
        <Group gap="xs">
          <Text size="sm" c="dimmed">Signed in as</Text>
          <Text size="sm" fw={600}>{user?.username}</Text>
          <Badge color={user?.group === "admin" ? "blue" : "gray"} variant="light" size="sm">
            {user?.group}
          </Badge>
        </Group>
      </Group>

      {/* ── Quick stat tiles ── */}
      <SimpleGrid cols={{ base: 1, xs: 2, sm: 3, md: 5 }} spacing="sm">

        {/* Service status */}
        <Paper shadow="xs" p="md" radius="md" withBorder>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color={available ? "green" : "red"} variant="light" size="lg" radius="md">
              {available ? <IconPlugConnected size={18} /> : <IconPlugConnectedX size={18} />}
            </ThemeIcon>
            <Stack gap={2}>
              <Text size="xs" c="dimmed">Sync Service</Text>
              <Text size="sm" fw={600}>{available ? "Online" : "Offline"}</Text>
            </Stack>
          </Group>
        </Paper>

        {/* Last sync time */}
        <Paper shadow="xs" p="md" radius="md" withBorder>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color={lastResult?.success ? "green" : lastResult ? "red" : "gray"} variant="light" size="lg" radius="md">
              {lastResult?.success
                ? <IconCircleCheck size={18} />
                : lastResult
                  ? <IconX size={18} />
                  : <IconClock size={18} />}
            </ThemeIcon>
            <Stack gap={2}>
              <Text size="xs" c="dimmed">Last Sync</Text>
              <Text size="sm" fw={600}>
                {lastResult ? formatRelativeTime(lastResult.completedAt) : "Never"}
              </Text>
            </Stack>
          </Group>
        </Paper>

        {/* Resources processed */}
        <Paper shadow="xs" p="md" radius="md" withBorder>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color="blue" variant="light" size="lg" radius="md">
              <IconSchool size={18} />
            </ThemeIcon>
            <Stack gap={2}>
              <Text size="xs" c="dimmed">Resources Synced</Text>
              <Text size="sm" fw={600}>
                {lastResult && lastResult.resourcesProcessed.length > 0
                  ? lastResult.resourcesProcessed.join(", ")
                  : "—"}
              </Text>
            </Stack>
          </Group>
        </Paper>

        {/* SIS errors */}
        <Paper shadow="xs" p="md" radius="md" withBorder>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color={lastResult && lastResult.errorCount > 0 ? "orange" : "gray"} variant="light" size="lg" radius="md">
              {lastResult && lastResult.errorCount > 0
                ? <IconAlertTriangle size={18} />
                : <IconUsers size={18} />}
            </ThemeIcon>
            <Stack gap={2}>
              <Text size="xs" c="dimmed">SIS Errors</Text>
              <Text size="sm" fw={600}>
                {lastResult ? (lastResult.errorCount > 0 ? lastResult.errorCount : "None") : "—"}
              </Text>
            </Stack>
          </Group>
        </Paper>

        {/* Next scheduled run */}
        <Paper shadow="xs" p="md" radius="md" withBorder>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color={status?.nextRunAt != null ? "teal" : "gray"} variant="light" size="lg" radius="md">
              <IconCalendarTime size={18} />
            </ThemeIcon>
            <Stack gap={2}>
              <Text size="xs" c="dimmed">Next Run</Text>
              <Text size="sm" fw={600}>{formatNextRun(status?.nextRunAt)}</Text>
            </Stack>
          </Group>
        </Paper>

      </SimpleGrid>

      <Paper shadow="xs" p="md" radius="md" withBorder>
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <ThemeIcon color={status?.configPath ? "blue" : "gray"} variant="light" size="lg" radius="md">
            <IconFileText size={18} />
          </ThemeIcon>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Text size="xs" c="dimmed">Sync Config File</Text>
            <Text
              size="sm"
              fw={600}
              ff="monospace"
              style={{ wordBreak: "break-all" }}
              title={status?.configPath ?? undefined}
            >
              {status?.configPath ?? "Config not loaded"}
            </Text>
          </Stack>
        </Group>
      </Paper>

      {/* ── Input file freshness ── */}
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
        {(inputs?.files ?? []).map((f) => {
          const iconColor = !f.exists ? "red" : f.modifiedSinceLastSync ? "orange" : "blue";
          const Icon = !f.exists ? IconFileX : IconFileText;
          const timeText = !f.exists
            ? "Missing"
            : f.mtime !== null
              ? formatRelativeTime(new Date(f.mtime).toISOString())
              : "—";
          return (
            <Paper key={f.key} shadow="xs" p="md" radius="md" withBorder>
              <Group gap="sm" wrap="nowrap" align="flex-start">
                <ThemeIcon color={iconColor} variant="light" size="lg" radius="md">
                  <Icon size={18} />
                </ThemeIcon>
                <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                  <Group gap={6} wrap="nowrap">
                    <Text size="xs" c="dimmed">{f.label}</Text>
                    {f.modifiedSinceLastSync && (
                      <Badge size="xs" color="orange" variant="light">Modified</Badge>
                    )}
                  </Group>
                  <Text size="sm" fw={600} title={f.path}>{timeText}</Text>
                </Stack>
              </Group>
            </Paper>
          );
        })}
        {/* Render 3 skeleton placeholders if inputs is null (initial load) */}
        {inputs === null && [0, 1, 2].map((i) => (
          <Paper key={i} shadow="xs" p="md" radius="md" withBorder>
            <Group gap="sm" wrap="nowrap">
              <ThemeIcon color="gray" variant="light" size="lg" radius="md">
                <IconFileText size={18} />
              </ThemeIcon>
              <Stack gap={2}>
                <Text size="xs" c="dimmed">Loading…</Text>
                <Text size="sm" fw={600}>—</Text>
              </Stack>
            </Group>
          </Paper>
        ))}
      </SimpleGrid>

      {/* ── Canvas Sync card ── */}
      <Paper shadow="xs" p="lg" radius="md" withBorder>
        <Stack gap="sm">

          {/* Header row */}
          <Group justify="space-between" align="flex-start">
            <Stack gap={4}>
              <Text fw={600} size="sm">Canvas Sync</Text>
              <Group gap="xs">
                <IconClock size={14} color="var(--mantine-color-dimmed)" />
                <Text size="xs" c="dimmed">
                  {status?.nextRunAt != null
                    ? `Next scheduled run ${formatNextRun(status.nextRunAt)}`
                    : "No schedule configured"}
                </Text>
              </Group>
            </Stack>
            <Button
              leftSection={<IconRefresh size={16} />}
              onClick={() => { void navigate("/sync"); }}
              variant={pendingReview ? "filled" : "default"}
              color={pendingReview ? "yellow" : undefined}
            >
              {pendingReview ? "Review pending sync" : isSyncing ? "View progress" : "Run Sync"}
            </Button>
          </Group>

          {/* Live progress — shown while syncing */}
          {isSyncing && status !== null && (
            <>
              <Divider />
              <Stack gap="xs">
                <Group justify="space-between">
                  <Badge color={phaseColor[currentPhase] ?? "gray"} variant="light">
                    {phaseLabel[currentPhase] ?? currentPhase}
                  </Badge>
                  {status.elapsedSeconds > 0 && (
                    <Group gap="xs">
                      <IconClock size={13} />
                      <Text size="xs" c="dimmed">{String(status.elapsedSeconds)}s elapsed</Text>
                    </Group>
                  )}
                </Group>
                <Progress
                  value={status.progress}
                  animated
                  striped
                  size="md"
                  radius="sm"
                  color={phaseColor[currentPhase] ?? "blue"}
                />
                {status.detail !== undefined && (
                  <Text size="xs" c="dimmed">{status.detail}</Text>
                )}
              </Stack>
            </>
          )}

          {/* Pending review notice */}
          {pendingReview && !isSyncing && (
            <>
              <Divider />
              <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
                A sync is awaiting your review before uploading to Canvas.
              </Alert>
            </>
          )}

          {/* Last result summary — shown when idle */}
          {!isSyncing && !pendingReview && lastResult !== null && (
            <>
              <Divider />
              <Group gap="sm" align="center">
                {lastResult.success
                  ? <IconCircleCheck size={16} color="var(--mantine-color-green-6)" />
                  : <IconX size={16} color="var(--mantine-color-red-6)" />}
                <Text size="sm">
                  {lastResult.success ? "Last sync completed successfully" : "Last sync failed"}
                  {" · "}
                  <Text span c="dimmed" size="sm">{formatRelativeTime(lastResult.completedAt)}</Text>
                </Text>
                {lastResult.errorCount > 0 && (
                  <Badge size="sm" color="orange" variant="light" ml="auto">
                    {lastResult.errorCount} SIS error{lastResult.errorCount !== 1 ? "s" : ""}
                  </Badge>
                )}
              </Group>
              {lastResult.resourcesProcessed.length > 0 && (
                <Group gap="xs">
                  {lastResult.resourcesProcessed.map((r) => (
                    <Badge key={r} size="xs" variant="light" color="blue">{r}</Badge>
                  ))}
                </Group>
              )}
              {lastResult.error !== undefined && lastResult.error !== "" && (
                <Text size="xs" c="red">{lastResult.error}</Text>
              )}
            </>
          )}

        </Stack>
      </Paper>

    </Stack>
  );
}
