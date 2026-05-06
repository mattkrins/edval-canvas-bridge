import { useEffect } from "react";
import {
  Title,
  Group,
  Stack,
  Paper,
  Code,
  Table,
  Center,
  Loader,
  ActionIcon,
  Tooltip,
  Text,
  Box,
  ThemeIcon,
} from "@mantine/core";
import { IconRefresh, IconAlertCircle, IconArchive } from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import {
  fetchBackups,
  selectBackups,
  selectBackupsPath,
  selectBackupsRetention,
  selectBackupsLoading,
  selectBackupsError,
} from "../store/slices/backupsSlice.js";
import { formatBytes, formatDateTime } from "../lib/format.js";

export default function BackupsPage() {
  const dispatch = useAppDispatch();

  const items = useAppSelector(selectBackups);
  const path = useAppSelector(selectBackupsPath);
  const retention = useAppSelector(selectBackupsRetention);
  const loading = useAppSelector(selectBackupsLoading);
  const error = useAppSelector(selectBackupsError);

  useEffect(() => {
    void dispatch(fetchBackups());
  }, [dispatch]);

  const handleRefresh = () => {
    void dispatch(fetchBackups());
  };

  return (
    <Stack h="calc(100vh - 56px - 2rem)" gap="md" style={{ overflow: "hidden" }}>
      <Group justify="space-between">
        <Group gap="sm">
          <ThemeIcon color="grape" variant="light" size="lg" radius="md">
            <IconArchive size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Backups</Title>
            <Text size="sm" c="dimmed">
              Archived sync outputs for recovery and review.
            </Text>
          </Stack>
        </Group>
        <Tooltip label="Refresh backups list">
          <ActionIcon variant="default" size="lg" onClick={handleRefresh} loading={loading}>
            <IconRefresh size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>

      {/* Info Panel */}
      <Paper withBorder p="md">
        <Stack gap="md">
          <Box>
            <Text size="sm" fw={500} c="dimmed" mb="xs">Location</Text>
            <Code block style={{ fontSize: 12, wordBreak: "break-all" }}>
              {path || "—"}
            </Code>
          </Box>
          <Box>
            <Text size="sm" fw={500} c="dimmed" mb="xs">Retention Policy</Text>
            <Text size="sm">
              {retention ? `${String(retention)} days` : "No automatic cleanup configured"}
            </Text>
          </Box>
        </Stack>
      </Paper>

      {/* Backups Table */}
      <Paper withBorder style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {loading && items.length === 0 ? (
          <Center style={{ flex: 1 }}>
            <Loader size="sm" />
          </Center>
        ) : error ? (
          <Center style={{ flex: 1 }}>
            <Stack align="center" gap="xs">
              <IconAlertCircle size={28} color="var(--mantine-color-red-6)" />
              <Text c="red" size="sm">{error}</Text>
            </Stack>
          </Center>
        ) : items.length === 0 ? (
          <Center style={{ flex: 1 }}>
            <Stack align="center" gap="xs">
              <IconArchive size={32} color="var(--mantine-color-dimmed)" />
              <Text c="dimmed" size="sm">No backups found</Text>
            </Stack>
          </Center>
        ) : (
          <div style={{ flex: 1, overflow: "auto" }}>
            <Table highlightOnHover withRowBorders style={{ tableLayout: "fixed", width: "100%" }}>
              <Table.Thead style={{ position: "sticky", top: 0, background: "var(--mantine-color-gray-0)" }}>
                <Table.Tr>
                  <Table.Th style={{ width: "40%" }}>Created</Table.Th>
                  <Table.Th style={{ width: "40%" }}>ID</Table.Th>
                  <Table.Th style={{ width: "20%" }}>Size</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {items.map((item) => (
                  <Table.Tr key={item.id}>
                    <Table.Td>
                      <Text size="sm">{formatDateTime(item.createdAt)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" ff="monospace">{item.id}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{formatBytes(item.size)}</Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </div>
        )}
      </Paper>
    </Stack>
  );
}
