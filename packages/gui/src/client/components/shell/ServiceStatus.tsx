import {
  HoverCard,
  Stack,
  Text,
  ActionIcon,
  ThemeIcon,
  Group,
} from "@mantine/core";
import { IconCircleFilled, IconPlayerPlay } from "@tabler/icons-react";
import { useNavigate } from "react-router";
import { useAppSelector } from "../../store/hooks.js";
import {
  selectSyncAvailable,
  selectSyncStatus,
  selectLastResult,
  selectStartingSync,
} from "../../store/slices/syncSlice.js";

type ServiceState = "running" | "stopped" | "starting" | "stopping" | "error";

const stateConfig: Record<ServiceState, { color: string; label: string }> = {
  running: { color: "green", label: "Running" },
  stopped: { color: "red", label: "Stopped" },
  starting: { color: "yellow", label: "Syncing..." },
  stopping: { color: "yellow", label: "Stopping..." },
  error: { color: "gray", label: "Unknown" },
};

export default function ServiceStatus() {
  const navigate = useNavigate();
  const available = useAppSelector(selectSyncAvailable);
  const status = useAppSelector(selectSyncStatus);
  const lastResult = useAppSelector(selectLastResult);
  const startingSync = useAppSelector(selectStartingSync);

  const derivedState: ServiceState = !available
    ? "stopped"
    : startingSync || status?.inProgress === true
      ? "starting"
      : "running";

  const lastSyncTime = lastResult
    ? new Date(lastResult.completedAt).toLocaleString()
    : undefined;

  const config = stateConfig[derivedState];

  const handleStart = () => {
    void navigate("/sync");
  };

  return (
    <HoverCard position="right-end" shadow="md" withinPortal>
      <HoverCard.Target>
        <Group gap="xs" wrap="nowrap" px="xs" py={6}>
          <ThemeIcon size="sm" radius="xl" variant="light" color={config.color}>
            <IconCircleFilled size={12} />
          </ThemeIcon>
          <Text size="xs" c="dimmed" style={{ flex: 1, lineHeight: 1.2 }}>
            {config.label}
          </Text>
        </Group>
      </HoverCard.Target>
      <HoverCard.Dropdown>
        <Stack gap="sm" style={{ minWidth: 250 }}>
          <div>
            <Text size="sm" fw={600}>
              Sync Service
            </Text>
            <Text size="xs" c="dimmed">
              Status: {config.label}
            </Text>
            <Text size="xs" c="dimmed">
              Last sync: {lastSyncTime ?? "Never"}
            </Text>
            {!available && (
              <Text size="xs" c="dimmed" mt={4}>
                Run <code>edval-canvas serve</code> to connect.
              </Text>
            )}
          </div>

          <Group justify="flex-end">
            <ActionIcon
              size="lg"
              variant="light"
              color="green"
              onClick={handleStart}
              disabled={!available || startingSync}
              title="Go to Sync page"
            >
              <IconPlayerPlay size={18} />
            </ActionIcon>
          </Group>
        </Stack>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}
