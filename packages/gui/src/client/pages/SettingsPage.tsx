import { useEffect, useState } from "react";
import {
  Title,
  Stack,
  Paper,
  TextInput,
  Button,
  Group,
  Alert,
  Text,
  Loader,
  Tooltip,
  ThemeIcon,
} from "@mantine/core";
import { IconAdjustments, IconAlertCircle, IconCheck } from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import {
  fetchSyncUrl,
  saveSyncUrl,
  selectSyncUrl,
  selectSyncUrlLoading,
  selectSyncUrlSaving,
} from "../store/slices/syncSlice.js";
import {
  fetchConfigPath,
  saveConfigPath,
  selectConfigPath,
  selectSettingsLoading,
} from "../store/slices/settingsSlice.js";

export default function SettingsPage() {
  const dispatch = useAppDispatch();

  const syncUrl = useAppSelector(selectSyncUrl);
  const syncUrlLoading = useAppSelector(selectSyncUrlLoading);
  const syncUrlSaving = useAppSelector(selectSyncUrlSaving);
  const configPath = useAppSelector(selectConfigPath);
  const settingsLoading = useAppSelector(selectSettingsLoading);

  const [syncUrlInput, setSyncUrlInput] = useState(syncUrl);
  const [syncUrlSaved, setSyncUrlSaved] = useState(false);
  const [syncUrlError, setSyncUrlError] = useState<string | null>(null);
  const [syncUrlTesting, setSyncUrlTesting] = useState(false);

  const [configPathInput, setConfigPathInput] = useState(configPath ?? "");
  const [configPathSaved, setConfigPathSaved] = useState(false);
  const [configPathError, setConfigPathError] = useState<string | null>(null);
  const [configPathTesting, setConfigPathTesting] = useState(false);

  useEffect(() => {
    void dispatch(fetchSyncUrl());
    void dispatch(fetchConfigPath());
  }, [dispatch]);

  useEffect(() => {
    setSyncUrlInput(syncUrl);
  }, [syncUrl]);

  useEffect(() => {
    setConfigPathInput(configPath ?? "");
  }, [configPath]);

  const handleSyncUrlSave = async () => {
    setSyncUrlError(null);
    setSyncUrlSaved(false);
    try {
      await dispatch(saveSyncUrl(syncUrlInput)).unwrap();
      setSyncUrlSaved(true);
      setTimeout(() => { setSyncUrlSaved(false); }, 3000);
    } catch (error) {
      setSyncUrlError(error instanceof Error ? error.message : "Failed to save sync URL");
    }
  };

  const handleSyncUrlTest = async () => {
    setSyncUrlError(null);
    setSyncUrlSaved(false);
    setSyncUrlTesting(true);
    try {
      const response = await fetch("/api/sync/health", { credentials: "include" });
      if (response.ok) {
        const data = (await response.json()) as { available?: boolean };
        if (data.available === false) {
          setSyncUrlError("Sync service responded but reported unavailable.");
        } else {
          setSyncUrlSaved(true);
          setTimeout(() => { setSyncUrlSaved(false); }, 3000);
        }
      } else {
        setSyncUrlError(`HTTP ${String(response.status)}: ${response.statusText}`);
      }
    } catch (error) {
      setSyncUrlError(error instanceof Error ? error.message : "Failed to connect to sync service");
    } finally {
      setSyncUrlTesting(false);
    }
  };

  const handleConfigPathTest = async () => {
    setConfigPathError(null);
    setConfigPathTesting(true);
    try {
      const response = await fetch(`/api/config`);
      if (response.ok) {
        setConfigPathSaved(true);
        setTimeout(() => { setConfigPathSaved(false); }, 3000);
      } else {
        setConfigPathError(`HTTP ${String(response.status)}: ${response.statusText}`);
      }
    } catch (error) {
      setConfigPathError(error instanceof Error ? error.message : "Failed to load config");
    } finally {
      setConfigPathTesting(false);
    }
  };

  const handleConfigPathSave = async () => {
    setConfigPathError(null);
    setConfigPathSaved(false);
    try {
      await dispatch(saveConfigPath(configPathInput)).unwrap();
      setConfigPathSaved(true);
      setTimeout(() => { setConfigPathSaved(false); }, 3000);
    } catch (error) {
      setConfigPathError(error instanceof Error ? error.message : "Failed to save config path");
    }
  };

  return (
    <Stack h="calc(100vh - 56px - 2rem)" gap="md" style={{ overflow: "auto" }}>
      <Stack gap="xs">
        <Group gap="sm">
          <ThemeIcon color="gray" variant="light" size="lg" radius="md">
            <IconAdjustments size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Settings</Title>
            <Text size="sm" c="dimmed">
              Configure GUI-specific settings separate from the sync engine.
            </Text>
          </Stack>
        </Group>
      </Stack>

      {/* Sync Server URL Card */}
      <Paper withBorder p="md">
        <Stack gap="md">
          <div>
            <Text fw={600} mb="xs">
              Sync Server URL
            </Text>
            <Text size="sm" c="dimmed" mb="md">
              The address where the CLI sync service is listening.
            </Text>
          </div>

          {syncUrlLoading ? (
            <Group justify="center">
              <Loader size="sm" />
            </Group>
          ) : (
            <>
              <TextInput
                label="URL"
                placeholder="http://localhost:3827"
                value={syncUrlInput}
                onChange={(e) => { setSyncUrlInput(e.currentTarget.value); }}
                disabled={syncUrlSaving}
              />

              {syncUrlError && (
                <Alert icon={<IconAlertCircle size={16} />} color="red" title="Error">
                  {syncUrlError}
                </Alert>
              )}

              {syncUrlSaved && (
                <Alert icon={<IconCheck size={16} />} color="green" title="Success">
                  Sync server is reachable.
                </Alert>
              )}

              <Group>
                <Tooltip
                  label={syncUrlInput !== syncUrl ? "Save the URL first to test it" : "Test connectivity to the sync service"}
                  withArrow
                >
                  <Button
                    component="span"
                    onClick={syncUrlInput === syncUrl ? () => { void handleSyncUrlTest(); } : undefined}
                    variant="default"
                    loading={syncUrlTesting}
                    disabled={syncUrlInput !== syncUrl || syncUrlTesting || syncUrlSaving}
                  >
                    Test
                  </Button>
                </Tooltip>
                <Button
                  onClick={() => { void handleSyncUrlSave(); }}
                  loading={syncUrlSaving}
                  disabled={syncUrlInput === syncUrl || syncUrlSaving}
                >
                  Save
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Paper>

      {/* Config File Path Card */}
      <Paper withBorder p="md">
        <Stack gap="md">
          <div>
            <Text fw={600} mb="xs">
              Configuration File Path
            </Text>
            <Text size="sm" c="dimmed" mb="md">
              Absolute path to the JSON configuration file that the sync engine reads.
            </Text>
          </div>

          {settingsLoading ? (
            <Group justify="center">
              <Loader size="sm" />
            </Group>
          ) : (
            <>
              <TextInput
                label="Path"
                placeholder="./.config"
                value={configPathInput}
                onChange={(e) => { setConfigPathInput(e.currentTarget.value); }}
                disabled={syncUrlSaving}
              />

              {configPathError && (
                <Alert icon={<IconAlertCircle size={16} />} color="red" title="Error">
                  {configPathError}
                </Alert>
              )}

              {configPathSaved && (
                <Alert icon={<IconCheck size={16} />} color="green" title="Success">
                  Configuration file is valid.
                </Alert>
              )}

              <Group>
                <Button
                  onClick={() => { void handleConfigPathTest(); }}
                  variant="default"
                  loading={configPathTesting}
                  disabled={configPathTesting || syncUrlSaving}
                >
                  Test
                </Button>
                <Button
                  onClick={() => { void handleConfigPathSave(); }}
                  loading={syncUrlSaving}
                  disabled={configPathInput === configPath || syncUrlSaving}
                >
                  Save
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
