import { useEffect, useState, useCallback } from "react";
import {
  Title,
  Text,
  Group,
  Stack,
  Paper,
  Badge,
  Select,
  TextInput,
  Table,
  Code,
  Box,
  Center,
  Loader,
  Pagination,
  Divider,
  ScrollArea,
  ActionIcon,
  Tooltip,
  ThemeIcon,
} from "@mantine/core";
import {
  IconRefresh,
  IconChevronDown,
  IconChevronRight,
  IconSearch,
  IconFileText,
  IconAlertCircle,
} from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import {
  fetchLogRuns,
  fetchLogEntries,
  selectRun,
  setLevelFilter,
  setSearchFilter,
  setEntriesOffset,
  selectLogRuns,
  selectLogRunsLoading,
  selectLogRunsError,
  selectSelectedRunId,
  selectLogEntries,
  selectLogEntriesTotal,
  selectLogEntriesLoading,
  selectLogEntriesError,
  selectEntriesOffset,
  selectLevelFilter,
  selectSearchFilter,
  type LogRun,
  type LogEntry,
} from "../store/slices/logsSlice.js";

// ── Constants ──────────────────────────────────────────────────────────────────

const PAGE_SIZE = 200;

const LEVEL_NAMES: Record<number, string> = {
  10: "TRACE",
  20: "DEBUG",
  30: "INFO",
  40: "WARN",
  50: "ERROR",
  60: "FATAL",
};

const STATUS_COLORS: Record<string, string> = {
  success: "green",
  warning: "yellow",
  error: "red",
  empty: "gray",
  in_progress: "blue",
  unknown: "gray",
};

const STATUS_LABELS: Record<string, string> = {
  success: "Success",
  warning: "Warning",
  error: "Error",
  empty: "Empty",
  in_progress: "Running",
  unknown: "Unknown",
};

const LEVEL_OPTIONS = [
  { value: "", label: "All levels" },
  { value: "20", label: "Debug +" },
  { value: "30", label: "Info +" },
  { value: "40", label: "Warn +" },
  { value: "50", label: "Error only" },
];

// ── Helpers ────────────────────────────────────────────────────────────────────

function getLevelName(level: number): string {
  return LEVEL_NAMES[level] ?? `L${String(level)}`;
}

function getLevelColor(level: number): string {
  if (level >= 50) return "red";
  if (level >= 40) return "yellow";
  if (level >= 30) return "blue";
  return "gray";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getContextFields(entry: LogEntry): Record<string, unknown> | null {
  const rest = { ...entry } as Record<string, unknown>;
  delete rest.time;
  delete rest.level;
  delete rest.pid;
  delete rest.hostname;
  delete rest.msg;
  return Object.keys(rest).length > 0 ? rest : null;
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function RunListItem({
  run,
  selected,
  onClick,
}: {
  run: LogRun;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Box
      onClick={onClick}
      p="xs"
      style={{
        cursor: "pointer",
        borderBottom: "1px solid var(--mantine-color-default-border)",
        background: selected ? "var(--mantine-color-blue-light)" : "transparent",
        transition: "background 0.1s",
      }}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Badge size="sm" color={STATUS_COLORS[run.status] ?? "gray"} variant="light">
          {STATUS_LABELS[run.status] ?? run.status}
        </Badge>
        <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
          {formatBytes(run.size)}
        </Text>
      </Group>
      <Text size="xs" mt={4} c={selected ? "blue" : undefined}>
        {formatDateTime(run.startedAt)}
      </Text>
      {run.status === "error" && run.error && (
        <Text size="xs" c="red" mt={2} lineClamp={2}>
          {run.error}
        </Text>
      )}
    </Box>
  );
}

function EntryRow({ entry, index }: { entry: LogEntry; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const context = getContextFields(entry);

  return (
    <>
      <Table.Tr
        onClick={() => { if (context) setExpanded(v => !v); }}
        style={{ cursor: context ? "pointer" : "default" }}
      >
        <Table.Td style={{ whiteSpace: "nowrap", width: 90 }}>
          <Text size="xs" c="dimmed" ff="monospace">
            {formatTime(entry.time)}
          </Text>
        </Table.Td>
        <Table.Td style={{ width: 72 }}>
          <Badge size="xs" color={getLevelColor(entry.level)} variant="light">
            {getLevelName(entry.level)}
          </Badge>
        </Table.Td>
        <Table.Td>
          <Group gap={4} wrap="nowrap">
            {context && (
              <Box style={{ flexShrink: 0, color: "var(--mantine-color-dimmed)" }}>
                {expanded ? (
                  <IconChevronDown size={12} />
                ) : (
                  <IconChevronRight size={12} />
                )}
              </Box>
            )}
            <Text size="xs" ff="monospace" style={{ wordBreak: "break-word" }}>
              {entry.msg}
            </Text>
          </Group>
        </Table.Td>
      </Table.Tr>
      {expanded && context && (
        <Table.Tr key={`${String(index)}-ctx`}>
          <Table.Td colSpan={3} style={{ paddingLeft: 32 }}>
            <Code block style={{ fontSize: 11, maxHeight: 300, overflow: "auto" }}>
              {JSON.stringify(context, null, 2)}
            </Code>
          </Table.Td>
        </Table.Tr>
      )}
    </>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function LogsPage() {
  const dispatch = useAppDispatch();

  const runs = useAppSelector(selectLogRuns);
  const runsLoading = useAppSelector(selectLogRunsLoading);
  const runsError = useAppSelector(selectLogRunsError);
  const selectedRunId = useAppSelector(selectSelectedRunId);
  const entries = useAppSelector(selectLogEntries);
  const entriesTotal = useAppSelector(selectLogEntriesTotal);
  const entriesLoading = useAppSelector(selectLogEntriesLoading);
  const entriesError = useAppSelector(selectLogEntriesError);
  const offset = useAppSelector(selectEntriesOffset);
  const levelFilter = useAppSelector(selectLevelFilter);
  const searchFilter = useAppSelector(selectSearchFilter);

  // Local search input — debounced before hitting Redux
  const [searchInput, setSearchInput] = useState(searchFilter);

  const selectedRun = runs.find(r => r.id === selectedRunId) ?? null;
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.ceil(entriesTotal / PAGE_SIZE);

  // Initial load
  useEffect(() => {
    void dispatch(fetchLogRuns());
  }, [dispatch]);

  // Fetch entries when selection or filters change
  useEffect(() => {
    if (!selectedRunId) return;
    void dispatch(
      fetchLogEntries({
        id: selectedRunId,
        offset,
        limit: PAGE_SIZE,
        level: levelFilter,
        search: searchFilter || undefined,
      })
    );
  }, [dispatch, selectedRunId, offset, levelFilter, searchFilter]);

  // Debounce search input → Redux
  useEffect(() => {
    const t = setTimeout(() => dispatch(setSearchFilter(searchInput)), 350);
    return () => { clearTimeout(t); };
  }, [searchInput, dispatch]);

  // Poll when selected run is in progress
  useEffect(() => {
    if (selectedRun?.status !== "in_progress") return;
    const interval = setInterval(() => {
      void dispatch(fetchLogRuns());
      if (selectedRunId) {
        void dispatch(
          fetchLogEntries({
            id: selectedRunId,
            offset,
            limit: PAGE_SIZE,
            level: levelFilter,
            search: searchFilter || undefined,
          })
        );
      }
    }, 3000);
    return () => { clearInterval(interval); };
  }, [dispatch, selectedRun?.status, selectedRunId, offset, levelFilter, searchFilter]);

  const handleRefresh = useCallback(() => {
    void dispatch(fetchLogRuns());
    if (selectedRunId) {
      void dispatch(
        fetchLogEntries({
          id: selectedRunId,
          offset,
          limit: PAGE_SIZE,
          level: levelFilter,
          search: searchFilter || undefined,
        })
      );
    }
  }, [dispatch, selectedRunId, offset, levelFilter, searchFilter]);

  const handleSelectRun = useCallback(
    (id: string) => {
      dispatch(selectRun(id));
      setSearchInput("");
      dispatch(setSearchFilter(""));
      dispatch(setLevelFilter(null));
    },
    [dispatch]
  );

  const handleLevelChange = useCallback(
    (value: string | null) => {
      dispatch(setLevelFilter(value ? parseInt(value, 10) : null));
    },
    [dispatch]
  );

  const handlePageChange = useCallback(
    (page: number) => {
      dispatch(setEntriesOffset((page - 1) * PAGE_SIZE));
    },
    [dispatch]
  );

  return (
    <Stack h="calc(100vh - 56px - 2rem)" gap="md" style={{ overflow: "hidden" }}>
      <Group justify="space-between">
        <Group gap="sm">
          <ThemeIcon color="blue" variant="light" size="lg" radius="md">
            <IconFileText size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Logs</Title>
            <Text size="sm" c="dimmed">
              Browse sync run history and detailed service output.
            </Text>
          </Stack>
        </Group>
        <Tooltip label="Refresh runs and entries">
          <ActionIcon variant="default" size="lg" onClick={handleRefresh} loading={runsLoading}>
            <IconRefresh size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>

      <Group align="stretch" style={{ flex: 1, minHeight: 0 }} gap="md" wrap="nowrap">
        {/* ── Run list ── */}
        <Paper
          withBorder
          style={{
            width: 260,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <Group px="xs" py="xs" style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}>
            <Text size="sm" fw={600}>
              Sync runs
            </Text>
            <Text size="xs" c="dimmed" ml="auto">
              {runs.length}
            </Text>
          </Group>
          {runsLoading && runs.length === 0 ? (
            <Center p="xl">
              <Loader size="sm" />
            </Center>
          ) : runsError ? (
            <Center p="xl">
              <Stack align="center" gap="xs">
                <IconAlertCircle size={32} color="var(--mantine-color-red-6)" />
                <Text size="sm" c="red" ta="center">{runsError}</Text>
              </Stack>
            </Center>
          ) : runs.length === 0 ? (
            <Center p="xl">
              <Stack align="center" gap="xs">
                <IconFileText size={32} color="var(--mantine-color-dimmed)" />
                <Text size="sm" c="dimmed">No log files found</Text>
              </Stack>
            </Center>
          ) : (
            <ScrollArea style={{ flex: 1 }}>
              {runs.map(run => (
                <RunListItem
                  key={run.id}
                  run={run}
                  selected={run.id === selectedRunId}
                  onClick={() => { handleSelectRun(run.id); }}
                />
              ))}
            </ScrollArea>
          )}
        </Paper>

        {/* ── Entry viewer ── */}
        <Paper
          withBorder
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          {!selectedRunId ? (
            <Center style={{ flex: 1 }}>
              <Stack align="center" gap="xs">
                <IconFileText size={48} color="var(--mantine-color-dimmed)" />
                <Text c="dimmed">Select a sync run to view its log</Text>
              </Stack>
            </Center>
          ) : (
            <>
              {/* Toolbar */}
              <Group
                p="sm"
                gap="sm"
                wrap="nowrap"
                style={{ borderBottom: "1px solid var(--mantine-color-default-border)", flexShrink: 0 }}
              >
                <Select
                  size="xs"
                  style={{ width: 140 }}
                  data={LEVEL_OPTIONS}
                  value={levelFilter !== null ? String(levelFilter) : ""}
                  onChange={handleLevelChange}
                  allowDeselect={false}
                />
                <TextInput
                  size="xs"
                  placeholder="Search…"
                  leftSection={<IconSearch size={14} />}
                  value={searchInput}
                  onChange={e => { setSearchInput(e.currentTarget.value); }}
                  style={{ flex: 1 }}
                />
                <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                  {entriesTotal} {entriesTotal === 1 ? "entry" : "entries"}
                </Text>
              </Group>

              {/* Entry table */}
              {entriesLoading && entries.length === 0 ? (
                <Center style={{ flex: 1 }}>
                  <Loader size="sm" />
                </Center>
              ) : entriesError ? (
                <Center style={{ flex: 1 }}>
                  <Stack align="center" gap="xs">
                    <IconAlertCircle size={28} color="var(--mantine-color-red-6)" />
                    <Text c="red" size="sm">{entriesError}</Text>
                  </Stack>
                </Center>
              ) : entries.length === 0 ? (
                <Center style={{ flex: 1 }}>
                  <Text c="dimmed" size="sm">No entries match the current filters</Text>
                </Center>
              ) : (
                <ScrollArea style={{ flex: 1 }}>
                  <Table
                    highlightOnHover
                    withRowBorders
                    style={{ tableLayout: "fixed", width: "100%" }}
                  >
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th style={{ width: 90 }}>Time</Table.Th>
                        <Table.Th style={{ width: 72 }}>Level</Table.Th>
                        <Table.Th>Message</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {entries.map((entry, i) => (
                        <EntryRow key={offset + i} entry={entry} index={offset + i} />
                      ))}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <>
                  <Divider />
                  <Group justify="center" p="xs">
                    <Pagination
                      size="sm"
                      value={currentPage}
                      onChange={handlePageChange}
                      total={totalPages}
                    />
                  </Group>
                </>
              )}
            </>
          )}
        </Paper>
      </Group>
    </Stack>
  );
}
