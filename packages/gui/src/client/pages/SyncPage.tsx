import { useEffect, useRef, useState } from "react";
import {
  Title, Text, Paper, Stack, Group, Button, Badge,
  Checkbox, Progress, Alert, Collapse, TextInput, Divider,
  Modal, List, ThemeIcon, Select, Table, ScrollArea,
} from "@mantine/core";
import {
  IconRefresh, IconAlertCircle, IconCircleCheck, IconX,
  IconChevronDown, IconChevronUp, IconClock, IconAlertTriangle, IconCloudUpload, IconChevronRight, IconAdjustments,
} from "@tabler/icons-react";
import { useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { fetchConfig, selectConfig, selectConfigError, selectConfigLoading } from "../store/slices/configSlice.js";
import {
  fetchSyncStatus, fetchSyncHealth, fetchSyncUrl, startSync, confirmSync, cancelSync,
  clearStartError, setStartError,
  selectSyncStatus, selectLastResult, selectSyncAvailable,
  selectStartingSync, selectStartError, selectSyncUrl,
  selectPendingReview, selectPendingDiff, selectPendingDiffRecords, selectConfirming,
  type SyncOptions, type DiffSummary, type SisImportError, type DiffRecords,
} from "../store/slices/syncSlice.js";
import { fetchConfigPath, selectConfigPath } from "../store/slices/settingsSlice.js";
import { phaseColor, phaseLabel } from "../lib/syncPhases.js";

// ── Constants ─────────────────────────────────────────────────────────────────

const ALL_RESOURCES = ["users", "courses", "sections", "enrollments"] as const;
type Resource = typeof ALL_RESOURCES[number];

const RESOURCE_LABELS: Record<Resource, string> = {
  users: "Users",
  courses: "Courses",
  sections: "Sections",
  enrollments: "Enrollments",
};

const SHOW_PROGRESS_PHASES = new Set(["initializing", "exporting", "loading", "processing", "uploading", "complete", "error"]);

function formatSyncTarget(endpoint: string): { host: string; account?: string } {
  try {
    const url = new URL(endpoint);
    const accountMatch = /\/accounts\/([^/]+)/.exec(url.pathname);
    return {
      host: url.host,
      account: accountMatch?.[1],
    };
  } catch {
    return { host: endpoint };
  }
}

function SyncTargetPanel({
  endpoint,
  configPath,
  loading,
  error,
  hasConfigOverride,
}: {
  endpoint?: string;
  configPath: string | null;
  loading: boolean;
  error: string | null;
  hasConfigOverride: boolean;
}) {
  if (loading && endpoint === undefined) {
    return (
      <Alert icon={<IconCloudUpload size={16} />} color="blue" variant="light">
        Loading sync target from config...
      </Alert>
    );
  }

  if (endpoint === undefined || endpoint === "") {
    return (
      <Alert icon={<IconAlertCircle size={16} />} color="orange" variant="light">
        Sync target is unavailable{error !== null ? `: ${error}` : "."}
      </Alert>
    );
  }

  const target = formatSyncTarget(endpoint);

  return (
    <Paper shadow="xs" p="md" radius="md" withBorder style={{ borderColor: "var(--mantine-color-blue-5)" }}>
      <Group justify="space-between" align="flex-start" gap="md">
        <Stack gap={4}>
          <Group gap="xs">
            <Text fw={700} size="sm">Current sync target</Text>
            <Badge color="blue" variant="light">{target.host}</Badge>
            {target.account !== undefined && (
              <Badge color="gray" variant="outline">Account {target.account}</Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" ff="monospace">{endpoint}</Text>
          {configPath !== null && (
            <Text size="xs" c="dimmed">Loaded from {configPath}</Text>
          )}
        </Stack>
        {hasConfigOverride && (
          <Badge color="orange" variant="light">
            Override path set
          </Badge>
        )}
      </Group>
      {hasConfigOverride && (
        <Alert icon={<IconAlertTriangle size={16} />} color="orange" variant="light" mt="sm">
          This run has a config path override. The actual Canvas target may differ from the loaded config shown here.
        </Alert>
      )}
    </Paper>
  );
}

// ── Warning modal config ───────────────────────────────────────────────────────

type AdvancedOption = "conclude" | "batch" | "override";

interface OptionWarning {
  title: string;
  color: string;
  icon: React.ReactNode;
  warnings: string[];
  confirmLabel: string;
}

const OPTION_WARNINGS: Record<AdvancedOption, OptionWarning> = {
  conclude: {
    title: "Enable Conclude?",
    color: "orange",
    icon: <IconAlertTriangle size={20} />,
    warnings: [
      "All enrollments and courses included in this sync will be marked as concluded in Canvas.",
      "Concluded courses are hidden from students and cannot be accessed until manually re-opened.",
      "This affects live Canvas data. A standard sync will not automatically revert these changes.",
    ],
    confirmLabel: "I understand, enable Conclude",
  },
  batch: {
    title: "Enable Batch Mode?",
    color: "red",
    icon: <IconAlertTriangle size={20} />,
    warnings: [
      "Batch mode will permanently DELETE any Canvas data not present in this sync.",
      "Courses, sections, and enrollments that exist in Canvas but are absent from Edval will be removed.",
      "This is a destructive, irreversible operation. Deleted Canvas data cannot be recovered.",
      "If a Batch Term ID is not specified, ALL unmatched data across every term will be affected.",
    ],
    confirmLabel: "I understand, enable Batch Mode",
  },
  override: {
    title: "Enable Override?",
    color: "yellow",
    icon: <IconAlertTriangle size={20} />,
    warnings: [
      "Override will replace manual changes made by Canvas administrators or teachers.",
      "Course names, section names, and other sticky fields edited directly in Canvas will be overwritten with Edval data.",
      "Teachers and admins will lose any customisations they have made in Canvas.",
    ],
    confirmLabel: "I understand, enable Override",
  },
};

// ── DiffSection ───────────────────────────────────────────────────────────────

const DIFF_COLUMNS: Record<keyof DiffRecords, { key: string; label: string }[]> = {
  users: [
    { key: "first_name",          label: "First name" },
    { key: "last_name",           label: "Last name" },
    { key: "login_id",            label: "Login ID" },
    { key: "email",               label: "Email" },
    { key: "declared_user_type",  label: "Type" },
  ],
  courses: [
    { key: "course_id",   label: "Course ID" },
    { key: "short_name",  label: "Short name" },
    { key: "long_name",   label: "Long name" },
    { key: "term_id",     label: "Term" },
  ],
  sections: [
    { key: "section_id",  label: "Section ID" },
    { key: "course_id",   label: "Course ID" },
    { key: "name",        label: "Name" },
    { key: "start_date",  label: "Start" },
    { key: "end_date",    label: "End" },
  ],
  enrollments: [
    { key: "user_id",     label: "User ID" },
    { key: "course_id",   label: "Course ID" },
    { key: "section_id",  label: "Section ID" },
    { key: "role",        label: "Role" },
  ],
};

function DiffSection({
  label, resource, diff, records,
}: {
  label: string;
  resource: keyof DiffRecords;
  diff: DiffSummary[keyof DiffSummary];
  records?: Record<string, string>[];
}) {
  const [expanded, setExpanded] = useState(false);
  const existing = diff.total - diff.new;
  const cols = DIFF_COLUMNS[resource];
  const canExpand = diff.new > 0;

  return (
    <Stack gap={4}>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={500} style={{ minWidth: 90 }}>{label}</Text>
        <Group gap="xs">
          <Badge size="sm" color="gray" variant="outline">{diff.total} total</Badge>
          {existing > 0 && (
            <Badge size="sm" color="teal" variant="light">{existing} existing</Badge>
          )}
          {canExpand && (
            <Badge
              size="sm"
              color="blue"
              variant="light"
              style={{ cursor: "pointer", userSelect: "none" }}
              onClick={() => { setExpanded((v) => !v); }}
              rightSection={expanded
                ? <IconChevronDown size={10} />
                : <IconChevronRight size={10} />}
            >
              {diff.new} new
            </Badge>
          )}
          {diff.total === 0 && (
            <Badge size="sm" color="gray" variant="light">no records</Badge>
          )}
        </Group>
      </Group>

      {canExpand && (
        <Collapse in={expanded}>
          {records !== undefined ? (
            <ScrollArea h={180} type="auto" style={{ borderRadius: "var(--mantine-radius-sm)", border: "1px solid var(--mantine-color-default-border)" }}>
              <Table striped highlightOnHover withColumnBorders style={{ fontSize: "var(--mantine-font-size-xs)" }}>
                <Table.Thead>
                  <Table.Tr>
                    {cols.map((c) => (
                      <Table.Th key={c.key} style={{ whiteSpace: "nowrap" }}>{c.label}</Table.Th>
                    ))}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {records.map((row, i) => (
                    <Table.Tr key={i}>
                      {cols.map((c) => (
                        <Table.Td key={c.key} style={{ whiteSpace: "nowrap" }}>{row[c.key] ?? "—"}</Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          ) : (
            <Text size="xs" c="dimmed" pl="xs">Loading record details...</Text>
          )}
        </Collapse>
      )}
    </Stack>
  );
}

// ── SyncPage ──────────────────────────────────────────────────────────────────

export default function SyncPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const status = useAppSelector(selectSyncStatus);
  const lastResult = useAppSelector(selectLastResult);
  const available = useAppSelector(selectSyncAvailable);
  const startingSync = useAppSelector(selectStartingSync);
  const startError = useAppSelector(selectStartError);
  const syncUrl = useAppSelector(selectSyncUrl);
  const storedConfigPath = useAppSelector(selectConfigPath);
  const loadedConfig = useAppSelector(selectConfig);
  const configLoading = useAppSelector(selectConfigLoading);
  const configError = useAppSelector(selectConfigError);
  const pendingReview = useAppSelector(selectPendingReview);
  const pendingDiff = useAppSelector(selectPendingDiff);
  const pendingDiffRecords = useAppSelector(selectPendingDiffRecords);
  const confirming = useAppSelector(selectConfirming);

  // Local UI state
  const [selected, setSelected] = useState(new Set<Resource>(ALL_RESOURCES));
  const [conclude, setConclude] = useState(false);
  const [batch, setBatch] = useState(false);
  const [override, setOverride] = useState(false);
  const [batchTerm, setBatchTerm] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pendingOption, setPendingOption] = useState<AdvancedOption | null>(null);
  const [filterEnabled, setFilterEnabled] = useState(false);
  const [filterScope, setFilterScope] = useState<"staff" | "student" | "course" | "section">("staff");
  const [filterValue, setFilterValue] = useState("");
  const [configPathOverride, setConfigPathOverride] = useState("");
  const [sisErrorsOpen, setSisErrorsOpen] = useState(false);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // On mount: initial checks
  useEffect(() => {
    void dispatch(fetchSyncHealth());
    void dispatch(fetchSyncUrl());
    void dispatch(fetchSyncStatus());
    void dispatch(fetchConfigPath());
    void dispatch(fetchConfig());
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [dispatch]);

  // Poll while sync is in flight or being confirmed (80→100%)
  useEffect(() => {
    const shouldPoll = startingSync || confirming || status?.inProgress === true;
    if (shouldPoll && !intervalRef.current) {
      intervalRef.current = setInterval(() => {
        void dispatch(fetchSyncStatus());
      }, 500);
    }
    if (!shouldPoll && intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
      void dispatch(fetchSyncStatus()); // final poll
    }
  }, [startingSync, confirming, status?.inProgress, dispatch]);

  // Checkbox helpers
  const allChecked = ALL_RESOURCES.every((r) => selected.has(r));
  const someChecked = ALL_RESOURCES.some((r) => selected.has(r)) && !allChecked;

  const toggleResource = (r: Resource) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(r)) next.delete(r);
      else next.add(r);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(allChecked ? new Set() : new Set(ALL_RESOURCES));
  };

  const requestOption = (option: AdvancedOption, checked: boolean) => {
    if (!checked) {
      // Unchecking never needs a warning
      switch (option) {
        case "conclude":
          setConclude(false);
        break;
        case "batch":
          setBatch(false);
          setBatchTerm("");
        break;
        case "override":
          setOverride(false);
        break;
      }
      return;
    }
    setPendingOption(option);
  };

  const confirmOption = () => {
    switch (pendingOption) {
      case "conclude":
        setConclude(true);
      break;
      case "batch":
        setBatch(true);
      break;
      case "override":
        setOverride(true);
      break;
    }
    setPendingOption(null);
  };

  const handleRunSync = () => {
    if (filterEnabled && !filterValue.trim()) {
      void dispatch(setStartError("Filter value (SIS ID) is required when a filter is enabled."));
      return;
    }

    const options: SyncOptions = {
      users: selected.has("users"),
      courses: selected.has("courses"),
      sections: selected.has("sections"),
      enrollments: selected.has("enrollments"),
      conclude,
      batch,
      override,
      batch_term: batch && batchTerm.trim() ? batchTerm.trim() : undefined,
      filter_scope: filterEnabled ? filterScope : undefined,
      filter_value: filterEnabled && filterValue.trim() ? filterValue.trim() : undefined,
      config: configPathOverride.trim() || undefined,
    };
    void dispatch(startSync(options));
  };

  const showProgress = confirming || startingSync || (status !== null && SHOW_PROGRESS_PHASES.has(status.phase) && status.phase !== "pending_review");
  const currentPhase = status?.phase ?? "idle";

  return (
    <Stack gap="lg">
      {/* Header */}
      <Group justify="space-between" align="center">
        <Group gap="sm">
          <ThemeIcon color="green" variant="light" size="lg" radius="md">
            <IconRefresh size={20} />
          </ThemeIcon>
          <Stack gap={2}>
            <Title order={2}>Sync</Title>
            <Text size="sm" c="dimmed">
              Preview, confirm, and monitor Canvas SIS imports.
            </Text>
          </Stack>
        </Group>
        <Group>
          <Button
            variant="subtle"
            leftSection={<IconAdjustments size={16} />}
            onClick={() => { void navigate("/settings"); }}
          >
            Settings
          </Button>
          <Button
            leftSection={<IconRefresh size={16} />}
            onClick={handleRunSync}
            loading={startingSync || confirming || status?.inProgress === true}
            disabled={!available || selected.size === 0 || status?.inProgress === true || pendingReview}
          >
            Run Sync
          </Button>
        </Group>
      </Group>

      <SyncTargetPanel
        endpoint={loadedConfig?.canvas.endpoint}
        configPath={storedConfigPath}
        loading={configLoading}
        error={configError}
        hasConfigOverride={configPathOverride.trim() !== ""}
      />

      {/* Unavailability alert */}
      {!available && (
        <Alert icon={<IconAlertCircle size={16} />} color="orange" variant="light">
          Sync service is not reachable at <strong>{syncUrl}</strong>. Make sure{" "}
          <code>edval-canvas serve</code> is running.
        </Alert>
      )}

      {/* Start error */}
      {startError !== null && (
        <Alert
          icon={<IconAlertCircle size={16} />}
          color="red"
          variant="light"
          withCloseButton
          onClose={() => { void dispatch(clearStartError()); }}
        >
          {startError}
        </Alert>
      )}

      {/* Options */}
      <Paper shadow="xs" p="lg" radius="md" withBorder>
        <Stack gap="md">
          <Text fw={600} size="sm">Resources</Text>

          <Group gap="xl">
            <Checkbox
              label="Select all"
              checked={allChecked}
              indeterminate={someChecked}
              onChange={toggleAll}
              disabled={startingSync}
            />
            <Divider orientation="vertical" />
            {ALL_RESOURCES.map((r) => (
              <Checkbox
                key={r}
                label={RESOURCE_LABELS[r]}
                checked={selected.has(r)}
                onChange={() => { toggleResource(r); }}
                disabled={startingSync}
              />
            ))}
          </Group>

          <Divider />

          {/* Advanced options toggle */}
          <Button
            variant="subtle"
            size="xs"
            onClick={() => { setAdvancedOpen((o) => !o); }}
            rightSection={advancedOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
            style={{ alignSelf: "flex-start" }}
          >
            Advanced options
          </Button>

          <Collapse in={advancedOpen}>
            <Stack gap="sm" pt="xs">
              <Checkbox
                label="Conclude"
                description="Conclude all enrollments and courses included in this sync"
                checked={conclude}
                onChange={(e) => { requestOption("conclude", e.currentTarget.checked); }}
                disabled={startingSync}
              />
              <Checkbox
                label="Batch mode"
                description="Delete all Canvas data that is not present in this sync — use with caution"
                checked={batch}
                onChange={(e) => { requestOption("batch", e.currentTarget.checked); }}
                disabled={startingSync || filterEnabled}
                color="orange"
              />
              {batch && (
                <TextInput
                  label="Batch term ID"
                  description="Limit batch deletions to this term SIS ID only"
                  placeholder="e.g. 2025"
                  value={batchTerm}
                  onChange={(e) => { setBatchTerm(e.currentTarget.value); }}
                  disabled={startingSync}
                  ml="lg"
                />
              )}
              <Checkbox
                label="Override"
                description="Override sticky UI changes on Canvas"
                checked={override}
                onChange={(e) => { requestOption("override", e.currentTarget.checked); }}
                disabled={startingSync}
              />

              <Divider label="Filter" labelPosition="left" />

              <Checkbox
                label="Filter to a specific record"
                description="Scope the entire sync to a single staff member, student, course, or section"
                checked={filterEnabled}
                onChange={(e) => {
                  setFilterEnabled(e.currentTarget.checked);
                  if (!e.currentTarget.checked) setFilterValue("");
                }}
                disabled={startingSync || batch}
              />
              {filterEnabled && (
                <Stack gap="xs" ml="lg">
                  <Select
                    label="Filter by"
                    description="Type of record to limit the sync to"
                    data={[
                      { value: "staff",   label: "Staff member" },
                      { value: "student", label: "Student" },
                      { value: "course",  label: "Course" },
                      { value: "section", label: "Section" },
                    ]}
                    value={filterScope}
                    onChange={(v) => { if (v) setFilterScope(v as typeof filterScope); }}
                    disabled={startingSync}
                    allowDeselect={false}
                  />
                  <TextInput
                    label="SIS ID"
                    description={
                      filterScope === "staff"   ? "Staff member's SIS ID (e.g. SFKEY)" :
                      filterScope === "student" ? "Student's SIS ID (e.g. STKEY)" :
                      filterScope === "course"  ? "Canvas course SIS ID (e.g. CS101_25)" :
                                                  "Canvas section SIS ID (e.g. CS101A)"
                    }
                    placeholder="Enter SIS ID…"
                    value={filterValue}
                    onChange={(e) => { setFilterValue(e.currentTarget.value); }}
                    disabled={startingSync}
                    error={filterValue.trim() === "" ? "Required" : undefined}
                  />
                </Stack>
              )}

              <Divider label="Config" labelPosition="left" />

              <TextInput
                label="Config path override"
                description="Leave empty to use the path configured in Settings"
                placeholder={storedConfigPath ?? ".config"}
                value={configPathOverride}
                onChange={(e) => { setConfigPathOverride(e.currentTarget.value); }}
                disabled={startingSync}
              />
            </Stack>
          </Collapse>
        </Stack>
      </Paper>

      {/* Diff review panel */}
      {pendingReview && (
        <Paper shadow="xs" p="lg" radius="md" withBorder style={{ borderColor: "var(--mantine-color-yellow-5)" }}>
          <Stack gap="md">
            <Group gap="sm">
              <ThemeIcon color="yellow" variant="light" size="md">
                <IconCloudUpload size={16} />
              </ThemeIcon>
              <div>
                <Text fw={600} size="sm">Review before uploading to Canvas</Text>
                {pendingDiff !== null
                  ? <Text size="xs" c="dimmed">Review the records that will be uploaded to Canvas.</Text>
                  : <Text size="xs" c="dimmed">A sync is waiting for your confirmation from a previous session.</Text>
                }
              </div>
            </Group>

            {pendingDiff !== null ? (
              <Stack gap="xs">
                <DiffSection label="Users"       resource="users"       diff={pendingDiff.users}       records={pendingDiffRecords?.users as Record<string, string>[] | undefined} />
                <DiffSection label="Courses"     resource="courses"     diff={pendingDiff.courses}     records={pendingDiffRecords?.courses as Record<string, string>[] | undefined} />
                <DiffSection label="Sections"    resource="sections"    diff={pendingDiff.sections}    records={pendingDiffRecords?.sections as Record<string, string>[] | undefined} />
                <DiffSection label="Enrollments" resource="enrollments" diff={pendingDiff.enrollments} records={pendingDiffRecords?.enrollments as Record<string, string>[] | undefined} />
              </Stack>
            ) : (
              <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
                Diff data is unavailable (the page may have been refreshed). You can still confirm the upload or cancel it.
              </Alert>
            )}

            <Group justify="flex-end" gap="sm" pt="xs">
              <Button
                variant="subtle"
                color="gray"
                disabled={confirming}
                onClick={() => { void dispatch(cancelSync()); }}
              >
                Cancel
              </Button>
              <Button
                color="blue"
                leftSection={<IconCloudUpload size={16} />}
                loading={confirming}
                onClick={() => { void dispatch(confirmSync()); }}
              >
                Confirm upload to Canvas
              </Button>
            </Group>
          </Stack>
        </Paper>
      )}

      {/* Progress */}
      {showProgress && (
        <Paper shadow="xs" p="lg" radius="md" withBorder>
          <Stack gap="sm">
            <Text fw={600} size="sm">Progress</Text>
            <Progress
              value={status?.progress ?? 0}
              animated={startingSync || confirming}
              striped={startingSync || confirming}
              size="lg"
              radius="sm"
            />
            {status?.detail !== undefined && (
              <Text size="xs" c="dimmed">{status.detail}</Text>
            )}
            {status?.jobProgress !== undefined && (
              <Stack gap={4}>
                <Text size="xs" c="dimmed" fw={500}>
                  {status.phase === 'exporting' ? 'Download' : 'Upload'}
                </Text>
                <Progress
                  value={status.jobProgress}
                  animated={startingSync || confirming}
                  striped={startingSync || confirming}
                  color={phaseColor[status.phase] ?? 'blue'}
                  size="sm"
                  radius="sm"
                />
              </Stack>
            )}
            <Group justify="space-between">
              <Badge color={phaseColor[currentPhase] ?? "gray"} variant="light">
                {phaseLabel[currentPhase] ?? currentPhase}
              </Badge>
              {(status?.elapsedSeconds ?? 0) > 0 && (
                <Group gap="xs">
                  <IconClock size={14} />
                  <Text size="xs" c="dimmed">{status?.elapsedSeconds}s elapsed</Text>
                </Group>
              )}
            </Group>
            {status?.error !== undefined && status.error !== "" && (
              <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
                {status.error}
              </Alert>
            )}
          </Stack>
        </Paper>
      )}

      {/* Advanced option confirmation modal */}
      <Modal
        opened={pendingOption !== null}
        onClose={() => { setPendingOption(null); }}
        title={
          pendingOption !== null ? (
            <Group gap="xs">
              <ThemeIcon color={OPTION_WARNINGS[pendingOption].color} variant="light" size="md">
                {OPTION_WARNINGS[pendingOption].icon}
              </ThemeIcon>
              <Text fw={600}>{OPTION_WARNINGS[pendingOption].title}</Text>
            </Group>
          ) : null
        }
        centered
        size="md"
      >
        {pendingOption !== null && (
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              Before enabling this option, please read and acknowledge the following:
            </Text>

            <List
              spacing="sm"
              icon={
                <ThemeIcon color={OPTION_WARNINGS[pendingOption].color} variant="light" size={20} radius="xl">
                  <IconAlertTriangle size={12} />
                </ThemeIcon>
              }
            >
              {OPTION_WARNINGS[pendingOption].warnings.map((w) => (
                <List.Item key={w}>
                  <Text size="sm">{w}</Text>
                </List.Item>
              ))}
            </List>

            <Divider />

            <Group justify="flex-end" gap="sm">
              <Button variant="subtle" color="gray" onClick={() => { setPendingOption(null); }}>
                Cancel
              </Button>
              <Button color={OPTION_WARNINGS[pendingOption].color} onClick={confirmOption}>
                {OPTION_WARNINGS[pendingOption].confirmLabel}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* SIS Errors Modal */}
      <Modal
        opened={sisErrorsOpen}
        onClose={() => { setSisErrorsOpen(false); }}
        title={<Text fw={600}>SIS Import Errors</Text>}
        size="xl"
      >
        {(lastResult?.sisErrors ?? []).length > 0 ? (
          <Stack gap="xs">
            {(lastResult?.sisErrors ?? []).map((e: SisImportError, i) => (
              <Paper key={i} p="sm" radius="sm" withBorder>
                <Stack gap={4}>
                  <Group justify="space-between" wrap="nowrap">
                    <Text size="sm" fw={500} c="red">{e.message}</Text>
                    <Badge size="xs" color="gray" variant="outline" style={{ whiteSpace: "nowrap" }}>
                      {e.file} · row {e.row}
                    </Badge>
                  </Group>
                  {e.row_info !== "" && (
                    <Text size="xs" c="dimmed" ff="monospace">{e.row_info}</Text>
                  )}
                </Stack>
              </Paper>
            ))}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">No error details available.</Text>
        )}
      </Modal>

      {/* Schedule status */}
      {(status?.nextRunAt != null || status?.lastScheduledSyncAt != null) && (
        <Paper shadow="xs" p="lg" radius="md" withBorder>
          <Stack gap="sm">
            <Group gap="xs" align="center">
              <IconClock size={16} />
              <Text fw={600} size="sm">Scheduled Sync</Text>
            </Group>
            <Group gap="xl">
              {status.nextRunAt != null && (
                <Stack gap={2}>
                  <Text size="xs" c="dimmed">Next run</Text>
                  <Text size="sm">{new Date(status.nextRunAt).toLocaleString()}</Text>
                </Stack>
              )}
              {status.lastScheduledSyncAt != null && (
                <Stack gap={2}>
                  <Text size="xs" c="dimmed">Last scheduled run</Text>
                  <Text size="sm">{new Date(status.lastScheduledSyncAt).toLocaleString()}</Text>
                </Stack>
              )}
            </Group>
          </Stack>
        </Paper>
      )}

      {/* Last result */}
      {lastResult !== null && (
        <Paper shadow="xs" p="lg" radius="md" withBorder>
          <Stack gap="sm">
            <Text fw={600} size="sm">Last Result</Text>
            <Group gap="sm" align="center">
              {lastResult.success ? (
                <IconCircleCheck size={18} color="var(--mantine-color-green-6)" />
              ) : (
                <IconX size={18} color="var(--mantine-color-red-6)" />
              )}
              <Text size="sm" fw={500}>
                {lastResult.success ? "Sync completed successfully" : "Sync failed"}
              </Text>
              <Text size="xs" c="dimmed" ml="auto">
                {new Date(lastResult.completedAt).toLocaleString()}
              </Text>
            </Group>

            {lastResult.resourcesProcessed.length > 0 && (
              <Group gap="xs">
                {lastResult.resourcesProcessed.map((r) => (
                  <Badge key={r} size="sm" variant="light" color="blue">
                    {r}
                  </Badge>
                ))}
                {lastResult.errorCount > 0 && (
                  <Badge
                    size="sm"
                    variant="light"
                    color="orange"
                    style={{ cursor: "pointer" }}
                    onClick={() => { setSisErrorsOpen(true); }}
                  >
                    {lastResult.errorCount} SIS error{lastResult.errorCount !== 1 ? "s" : ""} — click to view
                  </Badge>
                )}
              </Group>
            )}

            {lastResult.error !== undefined && lastResult.error !== "" && (
              <Text size="sm" c="red">{lastResult.error}</Text>
            )}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
