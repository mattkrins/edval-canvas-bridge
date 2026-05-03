import { HoverCard, Stack, Text, ThemeIcon, Group, Badge } from "@mantine/core";
import { IconAlertCircle, IconTag } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api.js";

interface VersionResponse {
  version: string;
}

export default function VersionChecker() {
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;

    void api.get<VersionResponse>("/api/version")
      .then((data) => {
        if (cancelled) return;
        setLatestVersion(data.version);
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const currentVersion = `v${__APP_VERSION__}`;
  const latestVersionLabel = latestVersion ? `v${latestVersion}` : null;
  const hasMismatch = latestVersionLabel !== null && latestVersionLabel !== currentVersion;

  return (
    <HoverCard position="right-end" shadow="md" openDelay={100} withinPortal>
      <HoverCard.Target>
        <Group
          px="xs"
          py={6}
          gap="xs"
          wrap="nowrap"
          style={{ cursor: "default", borderRadius: "var(--mantine-radius-sm)" }}
        >
          <ThemeIcon size="sm" radius="xl" variant="light" color="gray">
            <IconTag size={12} />
          </ThemeIcon>
          <Text size="xs" c="dimmed" style={{ flex: 1, lineHeight: 1.2 }}>
            {currentVersion}
          </Text>
          {hasMismatch && (
            <ThemeIcon size="sm" radius="xl" variant="light" color="orange">
              <IconAlertCircle size={12} />
            </ThemeIcon>
          )}
        </Group>
      </HoverCard.Target>
      <HoverCard.Dropdown>
        <Stack gap={4} style={{ minWidth: 180 }}>
          <Text size="sm" fw={600}>Version</Text>
          <Text size="xs" c="dimmed">Web App</Text>
          <Text size="xs" ff="monospace">{currentVersion}</Text>
          <Text size="xs" c="dimmed">GitHub</Text>
          {status === "loading" && (
            <Text size="xs" c="dimmed">Checking GitHub...</Text>
          )}
          {status === "error" && (
            <Text size="xs" c="dimmed">Unable to check GitHub version</Text>
          )}
          {latestVersionLabel && (
            <>
              <Text size="xs" ff="monospace">{latestVersionLabel}</Text>
              <Badge
                size="xs"
                variant="light"
                color={hasMismatch ? "orange" : "teal"}
                w="fit-content"
              >
                {hasMismatch ? "Update available" : "Up to date"}
              </Badge>
            </>
          )}
        </Stack>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}
