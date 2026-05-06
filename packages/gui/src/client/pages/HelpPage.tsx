import {
  Anchor,
  Button,
  Code,
  Divider,
  Group,
  List,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import {
  IconArchive,
  IconBrandGithub,
  IconExternalLink,
  IconFileText,
  IconHelpCircle,
  IconPlayerPlay,
  IconRefresh,
  IconSettings,
  IconShieldCheck,
  IconTerminal2,
} from "@tabler/icons-react";

const repoUrl = "https://github.com/mattkrins/edval-canvas-bridge";

const updateCommands = [
  "git pull",
  "npm install",
  "npm run build",
  "npm run build -w packages/gui",
  "Restart-Service edval-canvas-cli-service",
  "Restart-Service edval-canvas-gui-service",
];

function CommandBlock({ commands }: { commands: string[] }) {
  return (
    <Code block style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
      {commands.join("\n")}
    </Code>
  );
}

export default function HelpPage() {
  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start">
        <Group gap="sm">
          <ThemeIcon color="blue" variant="light" size="lg" radius="md">
            <IconHelpCircle size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Help</Title>
            <Text size="sm" c="dimmed">
              Day-to-day guide for running Edval Canvas Bridge.
            </Text>
          </Stack>
        </Group>

        <Button
          component="a"
          href={repoUrl}
          target="_blank"
          rel="noreferrer"
          variant="default"
          leftSection={<IconBrandGithub size={16} />}
          rightSection={<IconExternalLink size={14} />}
        >
          Repository
        </Button>
      </Group>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Group gap="sm">
              <ThemeIcon color="green" variant="light" radius="md">
                <IconPlayerPlay size={18} />
              </ThemeIcon>
              <Text fw={600}>Typical Workflow</Text>
            </Group>
            <List size="sm" spacing="xs">
              <List.Item>Export fresh Edval timetable JSON and CASES21 student and staff CSV files.</List.Item>
              <List.Item>Check the Dashboard for service health, source-file freshness, and the next scheduled run.</List.Item>
              <List.Item>Open Sync, run a preview, review the generated changes, then confirm or cancel the upload.</List.Item>
              <List.Item>Use Logs after each run to investigate warnings, errors, and Canvas import details.</List.Item>
            </List>
          </Stack>
        </Paper>

        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Group gap="sm">
              <ThemeIcon color="blue" variant="light" radius="md">
                <IconSettings size={18} />
              </ThemeIcon>
              <Text fw={600}>Configuration</Text>
            </Group>
            <Text size="sm" c="dimmed">
              Admin users can edit Canvas settings, file paths, templates, ignore rules, cleanup, and schedule options from Sync Config.
            </Text>
            <List size="sm" spacing="xs">
              <List.Item>Set the Canvas base URL and SIS API token before running uploads.</List.Item>
              <List.Item>Point source paths at the Edval JSON, student CSV, and staff CSV exports.</List.Item>
              <List.Item>Use Settings if the GUI needs a different sync service URL or config file path.</List.Item>
            </List>
          </Stack>
        </Paper>

        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Group gap="sm">
              <ThemeIcon color="orange" variant="light" radius="md">
                <IconShieldCheck size={18} />
              </ThemeIcon>
              <Text fw={600}>Safe Syncing</Text>
            </Group>
            <List size="sm" spacing="xs">
              <List.Item>Preview mode lets you inspect diffs before Canvas is changed.</List.Item>
              <List.Item>Confirm only after the resources and counts match what you expect.</List.Item>
              <List.Item>Use batch, conclude, and override options deliberately because they can change existing Canvas data.</List.Item>
              <List.Item>Backups and logs are retained according to the cleanup settings in the config.</List.Item>
            </List>
          </Stack>
        </Paper>

        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Group gap="sm">
              <ThemeIcon color="grape" variant="light" radius="md">
                <IconArchive size={18} />
              </ThemeIcon>
              <Text fw={600}>Where To Look</Text>
            </Group>
            <List size="sm" spacing="xs">
              <List.Item>Dashboard: service status, last run, input file freshness, and the next scheduled run.</List.Item>
              <List.Item>Sync: manual preview, confirm, cancel, and live progress.</List.Item>
              <List.Item>Logs: run history and detailed sync output.</List.Item>
              <List.Item>Backups: archived sync outputs for recovery and review.</List.Item>
              <List.Item>Users: admin-only account management.</List.Item>
            </List>
          </Stack>
        </Paper>
      </SimpleGrid>

      <Paper withBorder p="md" radius="md">
        <Stack gap="md">
          <Group gap="sm">
            <ThemeIcon color="teal" variant="light" radius="md">
              <IconRefresh size={18} />
            </ThemeIcon>
            <div>
              <Text fw={600}>Updating The App</Text>
              <Text size="sm" c="dimmed">
                The Windows installer is the preferred update path because it rebuilds assets and refreshes both service definitions.
              </Text>
            </div>
          </Group>

          <Stack gap="xs">
            <Text size="sm" fw={600}>Recommended Windows service update</Text>
            <CommandBlock commands={["powershell -ExecutionPolicy Bypass -File .\\deploy\\windows\\install.ps1"]} />
          </Stack>

          <Stack gap="xs">
            <Text size="sm" fw={600}>Manual update from the repository root</Text>
            <CommandBlock commands={updateCommands} />
          </Stack>

          <Text size="sm" c="dimmed">
            The installer preserves and updates the selected config file. If the repository folder or config file moves, rerun the installer and choose the new config path.
          </Text>
        </Stack>
      </Paper>

      <Paper withBorder p="md" radius="md">
        <Stack gap="md">
          <Group gap="sm">
            <ThemeIcon color="gray" variant="light" radius="md">
              <IconTerminal2 size={18} />
            </ThemeIcon>
            <div>
              <Text fw={600}>Useful Commands</Text>
              <Text size="sm" c="dimmed">Run these from the repository root when maintaining a local install.</Text>
            </div>
          </Group>

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <Stack gap="xs">
              <Text size="sm" fw={600}>Development stack</Text>
              <CommandBlock commands={["npm run dev"]} />
            </Stack>
            <Stack gap="xs">
              <Text size="sm" fw={600}>Production checks</Text>
              <CommandBlock commands={["npm run build", "npm run lint", "npm run typecheck"]} />
            </Stack>
            <Stack gap="xs">
              <Text size="sm" fw={600}>Start sync service manually</Text>
              <CommandBlock commands={["node packages/cli/dist/index.js serve --config .config --port 3827"]} />
            </Stack>
            <Stack gap="xs">
              <Text size="sm" fw={600}>Generate or repair config</Text>
              <CommandBlock commands={["node packages/cli/dist/index.js output-config --config .config --update"]} />
            </Stack>
          </SimpleGrid>

          <Divider />

          <Group gap={6}>
            <IconFileText size={16} color="var(--mantine-color-dimmed)" />
            <Text size="sm" c="dimmed">
              Full project documentation is in the{" "}
              <Anchor href={repoUrl} target="_blank" rel="noreferrer">
                GitHub repository
              </Anchor>
              .
            </Text>
          </Group>
        </Stack>
      </Paper>
    </Stack>
  );
}
